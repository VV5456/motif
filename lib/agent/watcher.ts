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
import { artifactFile, isStopped, responseCostUsd, turnStatusFor } from "./view";

const globalForWatchers = globalThis as unknown as { __watchers?: Set<string> };
const watchers = (globalForWatchers.__watchers ??= new Set<string>());

/**
 * Follows one response on the server, independent of any browser tab: records artifacts
 * as they appear (and archives them), saves the snapshot whenever the phase changes,
 * and settles cost when the response stops. The SSE route only relays.
 */
export function ensureWatcher(turnId: string, responseId: string): void {
  if (watchers.has(responseId)) return;
  watchers.add(responseId);
  void watch(turnId, responseId).finally(() => watchers.delete(responseId));
}

async function watch(turnId: string, responseId: string) {
  const gateway = getGateway();
  const turn = getTurn(turnId);
  if (!turn) return;
  let lastPhase = "";
  let last: AgentResponseView | null = null;
  try {
    for await (const snapshot of gateway.stream(responseId)) {
      last = snapshot;
      recordArtifacts(turn.conversation_id, turnId, snapshot);
      if (snapshot.fal.phase !== lastPhase) {
        lastPhase = snapshot.fal.phase;
        saveTurnSnapshot(turnId, snapshot, turnStatusFor(snapshot));
      }
    }
    if (last && isStopped(last)) await settle(turn.conversation_id, turnId, last);
  } catch (err) {
    console.warn(`[watcher] stream for ${responseId} ended with an error:`, err);
    if (gateway.mode === "mock") setTurnStatus(turnId, "interrupted");
  }
}

function recordArtifacts(conversationId: string, turnId: string, snapshot: AgentResponseView) {
  for (const art of snapshot.artifacts) {
    if (art.media_type !== "image" && art.media_type !== "video") continue;
    const file = artifactFile(art);
    if (!file) continue;
    const inserted = upsertArtifact({
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      turn_id: turnId,
      fal_artifact_id: art.id,
      media_type: art.media_type,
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
