import "server-only";
import {
  getArtifactByFalId,
  getConversation,
  getTurn,
  saveTurnSnapshot,
  setConversationCostTotal,
  setFalConversationId,
  setTurnStatus,
  touchConversation,
  upsertArtifact,
} from "../db/repository";
import { archiveArtifact } from "../media/archiver";
import { getGateway } from "./gateway";
import type { AgentResponseView } from "./types";
import { agentErrorMessage } from "../http";
import { artifactFile, artifactMedia, isStopped, responseCostUsd, turnStatusFor } from "./view";

/** Waits between attempts when a live stream breaks; any new snapshot starts the list over. */
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

const globalForWatchers = globalThis as unknown as { __watchers?: Map<string, Promise<void>> };
const watchers = (globalForWatchers.__watchers ??= new Map());

/**
 * Follows one response on the server, independent of any browser tab: records artifacts
 * as they appear (and archives them), saves the snapshot whenever the phase changes,
 * and settles cost when the response stops. The SSE route only relays.
 */
export function ensureWatcher(turnId: string, responseId: string): void {
  if (watchers.has(responseId)) return;
  watchers.set(
    responseId,
    watch(turnId, responseId).finally(() => watchers.delete(responseId)),
  );
}

/** Resolves once the run's final state and cost are saved, or after `ms`. */
export async function whenSettled(responseId: string, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([watchers.get(responseId), new Promise((r) => (timer = setTimeout(r, ms)))]);
  clearTimeout(timer);
}

async function watch(turnId: string, responseId: string) {
  const gateway = getGateway();
  const turn = getTurn(turnId);
  if (!turn) return;
  let lastPhase = "";
  let last: AgentResponseView | null = null;
  let attempt = 0;
  for (;;) {
    try {
      for await (const snapshot of gateway.stream(responseId)) {
        if (last && snapshot.fal.sequence_number > last.fal.sequence_number) attempt = 0;
        last = snapshot;
        recordArtifacts(turn.conversation_id, turnId, snapshot);
        if (snapshot.fal.phase !== lastPhase) {
          lastPhase = snapshot.fal.phase;
          saveTurnSnapshot(turnId, snapshot, turnStatusFor(snapshot));
        }
      }
      if (last && isStopped(last)) await settle(turn.conversation_id, turnId, last);
      return;
    } catch (err) {
      console.warn(`[watcher] stream for ${responseId} ended with an error:`, err);
      if (gateway.mode === "mock") return setTurnStatus(turnId, "interrupted");
      if (isPermanent(err)) return setTurnStatus(turnId, "failed", agentErrorMessage(err).message);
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
export function recordArtifacts(conversationId: string, turnId: string, snapshot: AgentResponseView) {
  for (const art of snapshot.artifacts) {
    const media = artifactMedia(art);
    const file = artifactFile(art);
    if (!media || !file) continue;
    const inserted = upsertArtifact({
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      turn_id: turnId,
      fal_artifact_id: art.id,
      media_type: media,
      mime_type: file.mime_type,
      remote_url: file.url,
    });
    if (inserted) {
      const row = getArtifactByFalId(art.id);
      if (row) void archiveArtifact(row);
    }
  }
}

async function settle(conversationId: string, turnId: string, snapshot: AgentResponseView) {
  setFalConversationId(conversationId, snapshot.fal.conversation_id);
  let cost = responseCostUsd(snapshot);
  // Live fallback when the response has no usage.cost: diff the conversation's billed total.
  if (cost === null && snapshot.status !== "in_progress") {
    const total = await getGateway().conversationCostNanoUsd(snapshot.fal.conversation_id);
    if (total !== null) {
      const previous = getConversation(conversationId)?.cost_total_nano ?? 0;
      cost = Math.max(0, total - previous) / 1e9;
      setConversationCostTotal(conversationId, total);
    }
  }
  saveTurnSnapshot(turnId, snapshot, turnStatusFor(snapshot), cost);
  touchConversation(conversationId);
}
