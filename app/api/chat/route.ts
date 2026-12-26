import { z } from "zod";
import { noteLiveError } from "@/lib/agent/availability";
import { getGateway, modeFor } from "@/lib/agent/gateway";
import type { AgentInputContent, AgentRequest } from "@/lib/agent/types";
import { ensureWatcher } from "@/lib/agent/watcher";
import { NO_FREE_PHOTO, type ChatResponseBody } from "@/lib/api-types";
import { rememberVisitor, requireUser } from "@/lib/auth/session";
import { canAddPhotos, freePhotoFor } from "@/lib/config";
import { db } from "@/lib/db";
import { takeFreePhoto } from "@/lib/db/guests";
import {
  activeTurn,
  createConversation,
  createTurn,
  getArtifactByFalId,
  getAttachment,
  getConversation,
  hasImages,
  linkAttachments,
  runningCount,
  setConversationMode,
  setFalConversationId,
  setTurnStarted,
  setTurnStatus,
  type TurnInput,
} from "@/lib/db/repository";
import { agentErrorMessage, crossSiteError, jsonError, slowDown } from "@/lib/http";
import { addressHash, clientAddress, countFreeTry, countMessage, countVisitorMessage, countVisitorSample } from "@/lib/rate-limit";
import { SHAPE_IDS } from "@/lib/shapes";
import { canStart, hold, overBudget, release } from "@/lib/spending";

const MAX_TEXT = 4000;
const MAX_ATTACHMENTS = 8;
/** Requests one account can have running at once, across its chats. */
const MAX_RUNNING = 3;
const Body = z.object({
  conversationId: z.string().min(1).optional(),
  text: z.string().default(""),
  attachmentIds: z.array(z.string()).default([]),
  artifactRefs: z.array(z.string()).max(4).default([]),
  refMode: z.enum(["edit", "reference"]).default("edit"),
  shape: z.enum(SHAPE_IDS).nullable().default(null),
  again: z.boolean().default(false),
});

/** Starts an agent response for a conversation and returns its id and first snapshot. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const caller = await requireUser();
  if (caller instanceof Response) return caller;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Invalid request.", 400);
  const { text, attachmentIds, artifactRefs, refMode, shape, again } = parsed.data;
  if (!text.trim() && attachmentIds.length === 0 && artifactRefs.length === 0) {
    return jsonError("Describe what you want to make.", 400);
  }
  if (text.length > MAX_TEXT) {
    return jsonError(`That message is too long. Keep it under ${MAX_TEXT.toLocaleString("en-US")} characters.`, 400);
  }
  if (attachmentIds.length > MAX_ATTACHMENTS) {
    return jsonError(`You can add up to ${MAX_ATTACHMENTS} pictures to a message. Remove some and send again.`, 400);
  }

  const gateway = getGateway(modeFor());
  const live = gateway.mode === "live";
  const visiting = caller.username === null;
  const address = clientAddress(request.headers);
  if (visiting && !canAddPhotos(caller) && (attachmentIds.length > 0 || (live && artifactRefs.length > 0))) {
    return jsonError("Sign in to edit photos or add your own.", 403, "sign_in");
  }
  const user = await rememberVisitor(request, caller);
  // The only wait before the message is saved, so two sends at once can't both pass the checks below.
  if (live && !(await canStart(user.id))) return overBudget(user.id);
  const existing = parsed.data.conversationId ? getConversation(user.id, parsed.data.conversationId) : undefined;
  if (parsed.data.conversationId) {
    if (!existing) return jsonError("Chat not found.", 404);
    // Conversation and artifact ids from one engine mean nothing to the other. A chat whose first
    // message never got through has none yet, so it can still go either way.
    if (existing.mode !== gateway.mode && existing.fal_conversation_id) {
      return jsonError(
        existing.mode === "mock"
          ? "This chat has sample pictures. Start a new chat to make real ones."
          : "This chat can be viewed but not continued right now. Start a new one.",
        409,
        "wrong_mode",
      );
    }
    if (activeTurn(user.id, existing.id)) {
      return jsonError("The agent is still working on this chat. Wait for it, or press Stop.", 409, "busy");
    }
  }

  // Build the SDK request: text, then attachments, then references to earlier results.
  const content: AgentInputContent[] = [];
  if (text.trim()) content.push({ type: "input_text", text: text.trim() });
  for (const id of attachmentIds) {
    const a = getAttachment(user.id, id);
    if (!a) return jsonError("An attachment is missing. Remove it and attach it again.", 400);
    // Added while pictures were samples, so fal was never given a copy.
    if (live && !a.public_url) return jsonError("Add that picture again, then send.", 400);
    const url = a.public_url ?? new URL(`/api/media/${a.id}`, request.url).toString();
    if (a.kind === "image" || (a.kind === "url" && a.mime_type?.startsWith("image"))) {
      content.push({ type: "input_image", image_url: url });
    } else {
      content.push({ type: "input_file", file_url: url, mime_type: a.mime_type ?? undefined });
    }
  }
  const refs: TurnInput["artifactRefs"] = [];
  for (const falId of artifactRefs) {
    const art = getArtifactByFalId(user.id, falId);
    if (!art) return jsonError("That earlier result is no longer available.", 400);
    if (art.conversation_id !== existing?.id) {
      return jsonError("That image is from another chat. Download it and attach it here instead.", 400);
    }
    content.push({ type: "fal.input_artifact", artifact_id: falId });
    refs.push({ falArtifactId: falId, mediaType: art.media_type });
  }

  const agentRequest: AgentRequest = {
    input: [{ role: "user", content }],
    ...(existing?.fal_conversation_id ? { conversation: existing.fal_conversation_id } : {}),
  };

  if (runningCount(user.id) >= MAX_RUNNING) {
    return jsonError(
      `You already have ${MAX_RUNNING} requests running. Wait for one to finish, or stop one.`,
      429,
      "slow_down",
    );
  }
  const wait = visiting ? countVisitorMessage(address) : countMessage(user.id);
  if (wait !== null) return slowDown("You're sending messages too quickly.", wait);
  if (visiting) {
    const freePhoto = freePhotoFor(user, request.headers);
    if (freePhoto === "used" || freePhoto === "shared") return jsonError(NO_FREE_PHOTO[freePhoto], 403, "sign_in");
    // Anything said after a picture could be an edit, and those cost far more than a new one.
    if (live && existing && hasImages(user.id, existing.id)) {
      return jsonError("Sign in to edit photos or add your own.", 403, "sign_in");
    }
    // On a copy with no accounts the only visitor is its owner, so samples aren't counted there.
    const tries = live ? countFreeTry(address) : canAddPhotos(user) ? null : countVisitorSample(address);
    if (tries !== null) return slowDown("That's all for today without signing in.", tries);
  }

  const turnId = crypto.randomUUID();
  if (live && !hold(user.id, turnId)) return overBudget(user.id);
  if (live && visiting) {
    takeFreePhoto(db(), { turnId, visitorId: user.id, addressHash: addressHash(request.headers) });
  }

  const conversationId = existing?.id ?? crypto.randomUUID();
  if (!existing) createConversation(user.id, conversationId, titleFrom(text), gateway.mode);
  else if (existing.mode !== gateway.mode) setConversationMode(user.id, conversationId, gateway.mode);

  // The turn row exists before start(), with its idempotency key, so a crash can't double-run.
  const idempotencyKey = crypto.randomUUID();
  createTurn(user.id, {
    id: turnId,
    conversationId,
    idempotencyKey,
    input: { text: text.trim(), attachmentIds, artifactRefs: refs, refMode, shape, request: agentRequest },
  });
  linkAttachments(user.id, attachmentIds, turnId);

  try {
    const snapshot = await gateway.start(agentRequest, {
      idempotencyKey,
      hasEarlierImages: !!existing && hasImages(user.id, existing.id),
      refMode: refs.length > 0 ? refMode : null,
      shape,
      again,
      onlyOne: live && visiting,
    });
    setTurnStarted(user.id, turnId, snapshot.id, snapshot);
    setFalConversationId(user.id, conversationId, snapshot.fal.conversation_id);
    ensureWatcher(user.id, turnId, snapshot.id);
    return Response.json({
      conversationId,
      turnId,
      responseId: snapshot.id,
      mode: gateway.mode,
      snapshot,
    } satisfies ChatResponseBody);
  } catch (err) {
    if (live) {
      release(turnId);
      await noteLiveError(err);
    }
    const e = agentErrorMessage(err);
    if (e.code === "paused" && !existing?.fal_conversation_id) {
      e.message = "Real images aren't available right now. Try again to see a sample picture instead.";
    }
    setTurnStatus(user.id, turnId, "failed", e.message);
    return jsonError(e.message, e.status, e.code, { conversationId, turnId });
  }
}

function titleFrom(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return "Image edit";
  return clean.length > 60 ? clean.slice(0, 57).trimEnd() + "…" : clean;
}
