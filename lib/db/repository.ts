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
  type TurnDTO,
} from "../api-types";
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
}

/** What we keep about a turn's input: the exact AgentRequest plus what the UI needs to redraw it. */
export interface TurnInput {
  text: string;
  attachmentIds: string[];
  artifactRefs: { falArtifactId: string; mediaType: "image" | "video" }[];
  /** Missing in chats from before references existed; those were all edits. */
  refMode?: RefMode;
  request: AgentRequest;
}

const now = () => Date.now();

// ---- conversations -----------------------------------------------------------

export function createConversation(id: string, title: string, mode: AgentMode) {
  const t = now();
  db()
    .prepare(
      "INSERT INTO conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(id, title, mode, t, t);
}

export function getConversation(id: string): ConversationRow | undefined {
  return db().prepare("SELECT * FROM conversations WHERE id = ?").get(id) as
    | ConversationRow
    | undefined;
}

export function setFalConversationId(id: string, falId: string) {
  db()
    .prepare(
      "UPDATE conversations SET fal_conversation_id = ? WHERE id = ? AND fal_conversation_id IS NULL",
    )
    .run(falId, id);
}

export function setTurnCost(turnId: string, usd: number) {
  db().prepare("UPDATE turns SET cost_usd = ? WHERE id = ?").run(usd, turnId);
}

export function touchConversation(id: string) {
  db().prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now(), id);
}

export function listConversations(): ConversationSummaryDTO[] {
  const rows = db()
    .prepare(
      `SELECT c.id, c.title, c.updated_at,
         (SELECT a.fal_artifact_id FROM artifacts a WHERE a.conversation_id = c.id
            ORDER BY (a.media_type = 'image') DESC, a.created_at DESC LIMIT 1) AS art_id,
         (SELECT a.media_type FROM artifacts a WHERE a.conversation_id = c.id
            ORDER BY (a.media_type = 'image') DESC, a.created_at DESC LIMIT 1) AS art_kind
       FROM conversations c ORDER BY c.updated_at DESC`,
    )
    .all() as {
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

export function renameConversation(id: string, title: string) {
  db().prepare("UPDATE conversations SET title = ? WHERE id = ?").run(title, id);
}

export function deleteConversation(id: string) {
  db().prepare("DELETE FROM conversations WHERE id = ?").run(id);
}

// ---- turns -------------------------------------------------------------------

export function createTurn(t: {
  id: string;
  conversationId: string;
  input: TurnInput;
  idempotencyKey: string;
}) {
  db()
    .prepare(
      `INSERT INTO turns (id, conversation_id, input_json, idempotency_key, status, created_at)
       VALUES (?, ?, ?, ?, 'running', ?)`,
    )
    .run(t.id, t.conversationId, JSON.stringify(t.input), t.idempotencyKey, now());
}

export function getTurn(id: string): TurnRow | undefined {
  return db().prepare("SELECT * FROM turns WHERE id = ?").get(id) as TurnRow | undefined;
}

export function getTurnByResponseId(responseId: string): TurnRow | undefined {
  return db().prepare("SELECT * FROM turns WHERE response_id = ?").get(responseId) as
    | TurnRow
    | undefined;
}

export function activeTurn(conversationId: string): TurnRow | undefined {
  return db()
    .prepare(
      "SELECT * FROM turns WHERE conversation_id = ? AND status IN ('running', 'waiting') LIMIT 1",
    )
    .get(conversationId) as TurnRow | undefined;
}

export function setTurnStarted(turnId: string, responseId: string, snapshot: AgentResponseView) {
  db()
    .prepare("UPDATE turns SET response_id = ?, last_snapshot_json = ? WHERE id = ?")
    .run(responseId, JSON.stringify(snapshot), turnId);
}

export function saveTurnSnapshot(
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
       WHERE id = ? AND (last_snapshot_json IS NULL
         OR json_extract(last_snapshot_json, '$.fal.sequence_number') <= ?)`,
    )
    .run(
      JSON.stringify(snapshot),
      status,
      costUsd ?? null,
      responseError(snapshot),
      turnId,
      snapshot.fal.sequence_number,
    );
}

export function setTurnStatus(turnId: string, status: TurnStatus, errorMessage?: string) {
  db()
    .prepare("UPDATE turns SET status = ?, error_message = COALESCE(?, error_message) WHERE id = ?")
    .run(status, errorMessage ?? null, turnId);
}

// ---- attachments -------------------------------------------------------------

export function createAttachment(a: Omit<AttachmentRow, "created_at" | "turn_id">) {
  db()
    .prepare(
      `INSERT INTO attachments (id, kind, local_path, public_url, mime_type, name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(a.id, a.kind, a.local_path, a.public_url, a.mime_type, a.name, now());
}

export function getAttachment(id: string): AttachmentRow | undefined {
  return db().prepare("SELECT * FROM attachments WHERE id = ?").get(id) as
    | AttachmentRow
    | undefined;
}

export function linkAttachments(ids: string[], turnId: string) {
  const stmt = db().prepare("UPDATE attachments SET turn_id = ? WHERE id = ? AND turn_id IS NULL");
  for (const id of ids) stmt.run(turnId, id);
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

export function upsertArtifact(a: Omit<ArtifactRow, "local_path" | "created_at">): boolean {
  const res = db()
    .prepare(
      `INSERT OR IGNORE INTO artifacts
         (id, conversation_id, turn_id, fal_artifact_id, media_type, mime_type, remote_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      a.id,
      a.conversation_id,
      a.turn_id,
      a.fal_artifact_id,
      a.media_type,
      a.mime_type,
      a.remote_url,
      now(),
    );
  return res.changes > 0;
}

export function setArtifactLocalPath(falArtifactId: string, localPath: string) {
  db()
    .prepare("UPDATE artifacts SET local_path = ? WHERE fal_artifact_id = ?")
    .run(localPath, falArtifactId);
}

export function hasImages(conversationId: string): boolean {
  return !!db()
    .prepare("SELECT 1 FROM artifacts WHERE conversation_id = ? AND media_type = 'image' LIMIT 1")
    .get(conversationId);
}

export function getArtifactByFalId(falArtifactId: string): ArtifactRow | undefined {
  return db().prepare("SELECT * FROM artifacts WHERE fal_artifact_id = ?").get(falArtifactId) as
    | ArtifactRow
    | undefined;
}

// ---- read model for the chat page --------------------------------------------

export function turnDTO(row: TurnRow): TurnDTO {
  const input = JSON.parse(row.input_json) as TurnInput;
  const attachments = input.attachmentIds
    .map((id) => getAttachment(id))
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
    responseId: row.response_id,
    snapshot: row.last_snapshot_json ? JSON.parse(row.last_snapshot_json) : null,
    errorMessage: row.error_message,
    costUsd: row.cost_usd,
    createdAt: row.created_at,
  };
}

export function conversationDTO(id: string): ConversationDTO | null {
  const c = getConversation(id);
  if (!c) return null;
  const turns = db()
    .prepare("SELECT * FROM turns WHERE conversation_id = ? ORDER BY created_at ASC")
    .all(id) as unknown as TurnRow[];
  return {
    conversation: {
      id: c.id,
      title: c.title || "Untitled chat",
      mode: c.mode,
      updatedAt: c.updated_at,
    },
    turns: turns.map(turnDTO),
  };
}
