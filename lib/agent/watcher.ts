import "server-only";
import {
  getArtifactByFalId,
  getConversation,
  getTurn,
  saveTurnSnapshot,
  setFalConversationId,
  setTurnStatus,
  touchConversation,
  upsertArtifact,
} from "../db/repository";
import { recordEnd, release } from "../spending";
import { archiveArtifact } from "../media/archiver";
import { noteLiveEnd, noteLiveError } from "./availability";
import { turnCostUsd } from "./cost";
import { getGateway } from "./gateway";
import type { AgentMode, AgentResponseView } from "./types";
import { agentErrorMessage } from "../http";
import { describeError } from "../log";
import { artifactFile, artifactMedia, isStopped, isTerminal, responseCostUsd, turnStatusFor } from "./view";

/** Waits between attempts when a live stream breaks; any new snapshot starts the list over. */
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

const globalForWatchers = globalThis as unknown as { __watchers?: Map<string, Promise<void>> };
const watchers = (globalForWatchers.__watchers ??= new Map());

/**
 * Follows one response on the server, independent of any browser tab: records artifacts
 * as they appear (and archives them), saves the snapshot whenever the phase changes,
 * and settles cost when the response stops. The SSE route only relays.
 */
export function ensureWatcher(userId: string, turnId: string, responseId: string): void {
  if (watchers.has(responseId)) return;
  watchers.set(
    responseId,
    watch(userId, turnId, responseId).finally(() => watchers.delete(responseId)),
  );
}

/** Resolves once the run's final state and cost are saved, or after `ms`. */
export async function whenSettled(responseId: string, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([watchers.get(responseId), new Promise((r) => (timer = setTimeout(r, ms)))]);
  clearTimeout(timer);
}

async function watch(userId: string, turnId: string, responseId: string) {
  const turn = getTurn(userId, turnId);
  const mode = turn && getConversation(userId, turn.conversation_id)?.mode;
  if (!turn || !mode) return;
  const gateway = getGateway(mode);
  let lastPhase = "";
  let last: AgentResponseView | null = null;
  let attempt = 0;
  for (;;) {
    try {
      for await (const snapshot of gateway.stream(responseId)) {
        if (last && snapshot.fal.sequence_number > last.fal.sequence_number) attempt = 0;
        last = snapshot;
        recordArtifacts(userId, turn.conversation_id, turnId, snapshot);
        if (snapshot.fal.phase !== lastPhase) {
          lastPhase = snapshot.fal.phase;
          saveTurnSnapshot(userId, turnId, snapshot, turnStatusFor(snapshot));
        }
      }
      if (last && isStopped(last)) await settle(userId, turn.conversation_id, turnId, last, mode);
      return;
    } catch (err) {
      console.warn(`[watcher] stream for ${responseId} ended with an error: ${describeError(err)}`);
      if (gateway.mode === "mock") return setTurnStatus(userId, turnId, "interrupted");
      await noteLiveError(err);
      // Nothing more will come, so the money held for it is priced from what was seen, or let go.
      if (isPermanent(err)) {
        if (last) recordEnd(userId, turnId, last, null);
        else release(userId, turnId);
        return setTurnStatus(userId, turnId, "failed", agentErrorMessage(err).message);
      }
      // The run is still going on fal. After the last retry the turn stays open, and
      // reopening the chat starts a new watcher.
      if (attempt >= RETRY_MS.length) return;
      await new Promise((r) => setTimeout(r, RETRY_MS[attempt++]));
    }
  }
}

/** Errors that retrying can't fix, such as a revoked key or a run fal no longer has. */
function isPermanent(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  return status !== undefined && status >= 400 && status < 500 && ![408, 409, 410, 429].includes(status);
}

/** Idempotent. Must run before a snapshot reaches the browser, which loads media by artifact id. */
export function recordArtifacts(
  userId: string,
  conversationId: string,
  turnId: string,
  snapshot: AgentResponseView,
) {
  for (const art of snapshot.artifacts) {
    const media = artifactMedia(art);
    const file = artifactFile(art);
    if (!media || !file) continue;
    const inserted = upsertArtifact(userId, {
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      turn_id: turnId,
      fal_artifact_id: art.id,
      media_type: media,
      mime_type: file.mime_type,
      remote_url: file.url,
    });
    if (inserted) {
      const row = getArtifactByFalId(userId, art.id);
      if (row) void archiveArtifact(userId, row);
    }
  }
}

/** Saves how a run ended and what it cost. Safe to call twice. */
export async function settle(
  userId: string,
  conversationId: string,
  turnId: string,
  snapshot: AgentResponseView,
  mode: AgentMode,
) {
  setFalConversationId(userId, conversationId, snapshot.fal.conversation_id);
  // Often still unpriced here; the browser asks again through /api/responses/:id/cost.
  const cost = isTerminal(snapshot) ? await turnCostUsd(snapshot, mode) : responseCostUsd(snapshot);
  saveTurnSnapshot(userId, turnId, snapshot, turnStatusFor(snapshot), cost);
  if (mode === "live" && isTerminal(snapshot)) {
    recordEnd(userId, turnId, snapshot, cost);
    noteLiveEnd(snapshot);
  }
  touchConversation(userId, conversationId);
}
