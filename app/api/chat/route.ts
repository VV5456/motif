import { z } from "zod";
import { getGateway } from "@/lib/agent/gateway";
import type { AgentInputContent, AgentRequest } from "@/lib/agent/types";
import { ensureWatcher } from "@/lib/agent/watcher";
import type { ChatResponseBody } from "@/lib/api-types";
import {
  activeTurn,
  createConversation,
  createTurn,
  getArtifactByFalId,
  getAttachment,
  getConversation,
  linkAttachments,
  setFalConversationId,
  setTurnStarted,
  setTurnStatus,
  type TurnInput,
} from "@/lib/db/repository";
import { agentErrorResponse, jsonError } from "@/lib/http";

const Body = z.object({
  conversationId: z.string().min(1).optional(),
  text: z.string().max(4000).default(""),
  attachmentIds: z.array(z.string()).max(8).default([]),
  artifactRefs: z.array(z.string()).max(4).default([]),
});

/** Starts an agent response for a conversation and returns its id and first snapshot. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Invalid request.", 400);
  const { text, attachmentIds, artifactRefs } = parsed.data;
  if (!text.trim() && attachmentIds.length === 0 && artifactRefs.length === 0) {
    return jsonError("Describe what you want to make.", 400);
  }

  const gateway = getGateway();
  let conversationId = parsed.data.conversationId;
  if (conversationId) {
    if (!getConversation(conversationId)) return jsonError("Chat not found.", 404);
    if (activeTurn(conversationId)) {
      return jsonError("The agent is still working on this chat. Wait for it, or press Stop.", 409, "busy");
    }
  } else {
    conversationId = crypto.randomUUID();
    createConversation(conversationId, titleFrom(text), gateway.mode);
  }
  const conversation = getConversation(conversationId)!;

  // Build the SDK request: text, then attachments, then references to earlier results.
  const content: AgentInputContent[] = [];
  if (text.trim()) content.push({ type: "input_text", text: text.trim() });
  for (const id of attachmentIds) {
    const a = getAttachment(id);
    if (!a) return jsonError("An attachment is missing. Remove it and attach it again.", 400);
    const url = a.public_url ?? new URL(`/api/media/${a.id}`, request.url).toString();
    if (a.kind === "image" || (a.kind === "url" && a.mime_type?.startsWith("image"))) {
      content.push({ type: "input_image", image_url: url });
    } else {
      content.push({ type: "input_file", file_url: url, mime_type: a.mime_type ?? undefined });
    }
  }
  const refs: TurnInput["artifactRefs"] = [];
  for (const falId of artifactRefs) {
    const art = getArtifactByFalId(falId);
    if (!art) return jsonError("That earlier result is no longer available.", 400);
    content.push({ type: "fal.input_artifact", artifact_id: falId });
    refs.push({ falArtifactId: falId, mediaType: art.media_type });
  }

  const agentRequest: AgentRequest = {
    input: [{ role: "user", content }],
    ...(conversation.fal_conversation_id ? { conversation: conversation.fal_conversation_id } : {}),
  };

  // The turn row exists before start(), with its idempotency key, so a crash can't double-run.
  const turnId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  createTurn({
    id: turnId,
    conversationId,
    idempotencyKey,
    input: { text: text.trim(), attachmentIds, artifactRefs: refs, request: agentRequest },
  });
  linkAttachments(attachmentIds, turnId);

  try {
    const snapshot = await gateway.start(agentRequest, { idempotencyKey });
    setTurnStarted(turnId, snapshot.id, snapshot);
    setFalConversationId(conversationId, snapshot.fal.conversation_id);
    ensureWatcher(turnId, snapshot.id);
    return Response.json({
      conversationId,
      turnId,
      responseId: snapshot.id,
      snapshot,
    } satisfies ChatResponseBody);
  } catch (err) {
    const res = agentErrorResponse(err);
    const body = (await res.clone().json()) as { error: string };
    setTurnStatus(turnId, "failed", body.error);
    return res;
  }
}

function titleFrom(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return "Image edit";
  return clean.length > 60 ? clean.slice(0, 57).trimEnd() + "…" : clean;
}
