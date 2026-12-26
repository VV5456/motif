import "server-only";
import type { AgentMode, AgentRequest, AgentResponseView, RefMode, TurnStatus } from "../agent/types";
import { responseError } from "../agent/view";
import {
  mediaUrl,
  type ArtifactRefDTO,
  type AttachmentDTO,
  type AttachmentKind,
  type ConversationDTO,
  type ConversationSummaryDTO,
  type ImageDTO,
  type TurnDTO,
} from "../api-types";
import type { Shape } from "../shapes";
import { db } from "./index";

// ---- row types ---------------------------------------------------------------

interface ConversationRow {
  id: string;
  title: string | null;
  fal_conversation_id: string | null;
  mode: AgentMode;
  created_at: number;
  updated_at: number;
}

export interface TurnRow {
  id: string;
  conversation_id: string;
  input_json: string;
  response_id: string | null;
  idempotency_key: string;
  status: TurnStatus;
  last_snapshot_json: string | null;
  error_message: string | null;
  cost_usd: number | null;
  created_at: number;
}

export interface AttachmentRow {
  id: string;
  turn_id: string | null;
  kind: AttachmentKind;
  local_path: string | null;
  public_url: string | null;
  mime_type: string | null;
  name: string | null;
  created_at: number;
}

export interface ArtifactRow {
  id: string;
  conversation_id: string;
  turn_id: string;
  fal_artifact_id: string;
  media_type: "image" | "video";
  mime_type: string | null;
  remote_url: string | null;
  local_path: string | null;
  created_at: number;
  /** Set once the user deletes it. The row stays, so a late update from the run can't bring it back. */
  deleted_at: number | null;
}

/** What we keep about a turn's input: the exact AgentRequest plus what the UI needs to redraw it. */
export interface TurnInput {
  text: string;
  attachmentIds: string[];
  artifactRefs: { falArtifactId: string; mediaType: "image" | "video" }[];
  /** Missing in chats from before references existed; those were all edits. */
  refMode?: RefMode;
  /** Missing in chats from before shapes could be picked. */
  shape?: Shape | null;
  request: AgentRequest;
}

const now = () => Date.now();

// Every function below takes the owner's id first and only touches that user's rows, so another
// user's chat, run or picture looks the same as one that doesn't exist.
const OWN_CHAT = "conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)";

// ---- conversations -----------------------------------------------------------

export function createConversation(userId: string, id: string, title: string, mode: AgentMode) {
  const t = now();
  db()
    .prepare(
      "INSERT INTO conversations (id, user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(id, userId, title, mode, t, t);
}

export function getConversation(userId: string, id: string): ConversationRow | undefined {
  return db().prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?").get(id, userId) as
    | ConversationRow
    | undefined;
}

export function setFalConversationId(userId: string, id: string, falId: string) {
  db()
    .prepare(
      "UPDATE conversations SET fal_conversation_id = ? WHERE id = ? AND user_id = ? AND fal_conversation_id IS NULL",
    )
    .run(falId, id, userId);
}

/** Only for a chat that hasn't reached either engine yet. */
export function setConversationMode(userId: string, id: string, mode: AgentMode) {
  db()
    .prepare("UPDATE conversations SET mode = ? WHERE id = ? AND user_id = ? AND fal_conversation_id IS NULL")
    .run(mode, id, userId);
}

export function setTurnCost(userId: string, turnId: string, usd: number) {
  db().prepare(`UPDATE turns SET cost_usd = ? WHERE id = ? AND ${OWN_CHAT}`).run(usd, turnId, userId);
}

export function touchConversation(userId: string, id: string) {
  db().prepare("UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?").run(now(), id, userId);
}

export function listConversations(userId: string): ConversationSummaryDTO[] {
  const rows = db()
    .prepare(
      `SELECT c.id, c.title, c.updated_at,
         (SELECT a.fal_artifact_id FROM artifacts a WHERE a.conversation_id = c.id AND a.deleted_at IS NULL
            ORDER BY (a.media_type = 'image') DESC, a.created_at DESC LIMIT 1) AS art_id,
         (SELECT a.media_type FROM artifacts a WHERE a.conversation_id = c.id AND a.deleted_at IS NULL
            ORDER BY (a.media_type = 'image') DESC, a.created_at DESC LIMIT 1) AS art_kind
       FROM conversations c WHERE c.user_id = ? ORDER BY c.updated_at DESC`,
    )
    .all(userId) as {
    id: string;
    title: string | null;
    updated_at: number;
    art_id: string | null;
    art_kind: "image" | "video" | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    title: r.title || "Untitled chat",
    updatedAt: r.updated_at,
    thumbnailUrl: r.art_id ? mediaUrl(r.art_id) : null,
    thumbnailKind: r.art_kind,
  }));
}

export function renameConversation(userId: string, id: string, title: string) {
  db().prepare("UPDATE conversations SET title = ? WHERE id = ? AND user_id = ?").run(title, id, userId);
}

export function deleteConversation(userId: string, id: string) {
  db().prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?").run(id, userId);
}

// ---- turns -------------------------------------------------------------------

export function createTurn(
  userId: string,
  t: { id: string; conversationId: string; input: TurnInput; idempotencyKey: string },
) {
  db()
    .prepare(
      `INSERT INTO turns (id, conversation_id, input_json, idempotency_key, status, created_at)
       SELECT ?, id, ?, ?, 'running', ? FROM conversations WHERE id = ? AND user_id = ?`,
    )
    .run(t.id, JSON.stringify(t.input), t.idempotencyKey, now(), t.conversationId, userId);
}

export function getTurn(userId: string, id: string): TurnRow | undefined {
  return db().prepare(`SELECT * FROM turns WHERE id = ? AND ${OWN_CHAT}`).get(id, userId) as TurnRow | undefined;
}

export function getTurnByResponseId(userId: string, responseId: string): TurnRow | undefined {
  return db().prepare(`SELECT * FROM turns WHERE response_id = ? AND ${OWN_CHAT}`).get(responseId, userId) as
    | TurnRow
    | undefined;
}

export function activeTurn(userId: string, conversationId: string): TurnRow | undefined {
  return db()
    .prepare(
      `SELECT * FROM turns WHERE conversation_id = ? AND ${OWN_CHAT} AND status IN ('running', 'waiting') LIMIT 1`,
    )
    .get(conversationId, userId) as TurnRow | undefined;
}

/** A run left open for half an hour has lost its connection to fal, so it no longer counts. */
const STALE_RUN_MS = 30 * 60_000;

/** Runs in progress across all of a user's chats. Ones waiting for an answer don't count. */
export function runningCount(userId: string): number {
  const row = db()
    .prepare(`SELECT COUNT(*) AS n FROM turns WHERE status = 'running' AND created_at > ? AND ${OWN_CHAT}`)
    .get(now() - STALE_RUN_MS, userId) as { n: number };
  return row.n;
}

export function setTurnStarted(
  userId: string,
  turnId: string,
  responseId: string,
  snapshot: AgentResponseView,
) {
  db()
    .prepare(`UPDATE turns SET response_id = ?, last_snapshot_json = ? WHERE id = ? AND ${OWN_CHAT}`)
    .run(responseId, JSON.stringify(snapshot), turnId, userId);
}

export function saveTurnSnapshot(
  userId: string,
  turnId: string,
  snapshot: AgentResponseView,
  status: TurnStatus,
  costUsd?: number | null,
) {
  db()
    .prepare(
      // Never move a turn backwards: an older snapshot (by sequence number) is ignored.
      `UPDATE turns SET last_snapshot_json = ?, status = ?,
         cost_usd = COALESCE(?, cost_usd), error_message = ?
       WHERE id = ? AND ${OWN_CHAT} AND (last_snapshot_json IS NULL
         OR json_extract(last_snapshot_json, '$.fal.sequence_number') <= ?)`,
    )
    .run(
      JSON.stringify(snapshot),
      status,
      costUsd ?? null,
      responseError(snapshot),
      turnId,
      userId,
      snapshot.fal.sequence_number,
    );
}

export function setTurnStatus(userId: string, turnId: string, status: TurnStatus, errorMessage?: string) {
  db()
    .prepare(`UPDATE turns SET status = ?, error_message = COALESCE(?, error_message) WHERE id = ? AND ${OWN_CHAT}`)
    .run(status, errorMessage ?? null, turnId, userId);
}

// ---- attachments -------------------------------------------------------------

export function createAttachment(userId: string, a: Omit<AttachmentRow, "created_at" | "turn_id">) {
  db()
    .prepare(
      `INSERT INTO attachments (id, user_id, kind, local_path, public_url, mime_type, name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(a.id, userId, a.kind, a.local_path, a.public_url, a.mime_type, a.name, now());
}

export function getAttachment(userId: string, id: string): AttachmentRow | undefined {
  return db().prepare("SELECT * FROM attachments WHERE id = ? AND user_id = ?").get(id, userId) as
    | AttachmentRow
    | undefined;
}

export function linkAttachments(userId: string, ids: string[], turnId: string) {
  const stmt = db().prepare("UPDATE attachments SET turn_id = ? WHERE id = ? AND user_id = ? AND turn_id IS NULL");
  for (const id of ids) stmt.run(turnId, id, userId);
}

export function attachmentDTO(a: AttachmentRow): AttachmentDTO {
  return {
    id: a.id,
    kind: a.kind,
    previewUrl: a.kind === "url" ? a.public_url! : mediaUrl(a.id),
    mimeType: a.mime_type,
    name: a.name,
  };
}

// ---- artifacts ---------------------------------------------------------------

export function upsertArtifact(userId: string, a: Omit<ArtifactRow, "local_path" | "created_at" | "deleted_at">): boolean {
  const res = db()
    .prepare(
      `INSERT OR IGNORE INTO artifacts
         (id, conversation_id, turn_id, fal_artifact_id, media_type, mime_type, remote_url, created_at)
       SELECT ?, id, ?, ?, ?, ?, ?, ? FROM conversations WHERE id = ? AND user_id = ?`,
    )
    .run(
      a.id,
      a.turn_id,
      a.fal_artifact_id,
      a.media_type,
      a.mime_type,
      a.remote_url,
      now(),
      a.conversation_id,
      userId,
    );
  return res.changes > 0;
}

/** False if the picture was deleted while its file was being saved. */
export function setArtifactLocalPath(userId: string, falArtifactId: string, localPath: string): boolean {
  const res = db()
    .prepare(`UPDATE artifacts SET local_path = ? WHERE fal_artifact_id = ? AND deleted_at IS NULL AND ${OWN_CHAT}`)
    .run(localPath, falArtifactId, userId);
  return res.changes > 0;
}

export function markArtifactDeleted(userId: string, falArtifactId: string) {
  db()
    .prepare(
      `UPDATE artifacts SET deleted_at = ?, local_path = NULL, remote_url = NULL WHERE fal_artifact_id = ? AND ${OWN_CHAT}`,
    )
    .run(now(), falArtifactId, userId);
}

/** Every file a chat has on disk: its results and the photos added to it. */
export function chatFiles(userId: string, conversationId: string): string[] {
  const rows = db()
    .prepare(
      `SELECT local_path FROM artifacts WHERE conversation_id = ?1 AND conversation_id IN
         (SELECT id FROM conversations WHERE user_id = ?2) AND local_path IS NOT NULL
       UNION
       SELECT local_path FROM attachments WHERE user_id = ?2 AND local_path IS NOT NULL
         AND turn_id IN (SELECT id FROM turns WHERE conversation_id = ?1)`,
    )
    .all(conversationId, userId) as { local_path: string }[];
  return rows.map((r) => r.local_path);
}

/** Whether a chat has ever had an image. Deleted ones count: the agent still knows about them. */
export function hasImages(userId: string, conversationId: string): boolean {
  return !!db()
    .prepare(`SELECT 1 FROM artifacts WHERE conversation_id = ? AND ${OWN_CHAT} AND media_type = 'image' LIMIT 1`)
    .get(conversationId, userId);
}

/** Pictures from all of a user's chats, newest first, starting after one already shown. */
export function listImages(userId: string, limit: number, after?: { createdAt: number; id: string }): ImageDTO[] {
  const rows = db()
    .prepare(
      `SELECT a.fal_artifact_id AS id, a.created_at, c.id AS conversation_id, c.title, c.mode
       FROM artifacts a JOIN conversations c ON c.id = a.conversation_id
       WHERE c.user_id = ? AND a.media_type = 'image' AND a.deleted_at IS NULL
         AND (a.created_at, a.fal_artifact_id) < (?, ?)
       ORDER BY a.created_at DESC, a.fal_artifact_id DESC LIMIT ?`,
    )
    .all(userId, after?.createdAt ?? Number.MAX_SAFE_INTEGER, after?.id ?? "", limit) as {
    id: string;
    created_at: number;
    conversation_id: string;
    title: string | null;
    mode: AgentMode;
  }[];
  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    title: r.title || "Untitled chat",
    mode: r.mode,
    createdAt: r.created_at,
  }));
}

export function getArtifactByFalId(userId: string, falArtifactId: string): ArtifactRow | undefined {
  return db()
    .prepare(`SELECT * FROM artifacts WHERE fal_artifact_id = ? AND deleted_at IS NULL AND ${OWN_CHAT}`)
    .get(falArtifactId, userId) as ArtifactRow | undefined;
}

// ---- read model for the chat page --------------------------------------------

function turnDTO(userId: string, row: TurnRow): TurnDTO {
  const input = JSON.parse(row.input_json) as TurnInput;
  const attachments = input.attachmentIds
    .map((id) => getAttachment(userId, id))
    .filter((a): a is AttachmentRow => !!a)
    .map(attachmentDTO);
  const artifactRefs: ArtifactRefDTO[] = input.artifactRefs.map((r) => ({
    falArtifactId: r.falArtifactId,
    mediaType: r.mediaType,
    previewUrl: mediaUrl(r.falArtifactId),
  }));
  return {
    id: row.id,
    status: row.status,
    text: input.text,
    attachments,
    artifactRefs,
    refMode: input.refMode ?? "edit",
    shape: input.shape ?? null,
    responseId: row.response_id,
    snapshot: row.last_snapshot_json ? JSON.parse(row.last_snapshot_json) : null,
    errorMessage: row.error_message,
    costUsd: row.cost_usd,
    createdAt: row.created_at,
  };
}

export function conversationDTO(userId: string, id: string): ConversationDTO | null {
  const c = getConversation(userId, id);
  if (!c) return null;
  const turns = db()
    .prepare("SELECT * FROM turns WHERE conversation_id = ? ORDER BY created_at ASC")
    .all(id) as unknown as TurnRow[];
  const deleted = db()
    .prepare("SELECT fal_artifact_id AS id FROM artifacts WHERE conversation_id = ? AND deleted_at IS NOT NULL")
    .all(id) as { id: string }[];
  return {
    conversation: {
      id: c.id,
      title: c.title || "Untitled chat",
      mode: c.fal_conversation_id ? c.mode : null,
      updatedAt: c.updated_at,
    },
    turns: turns.map((t) => turnDTO(userId, t)),
    deletedPictures: deleted.map((d) => d.id),
  };
}
