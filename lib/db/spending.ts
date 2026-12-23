// What each account has spent on real images. Kept apart from chats, so deleting one changes nothing here.
import type { DatabaseSync } from "node:sqlite";
import { VISITOR_PREFIX, isVisitor } from "./guests";

export interface UnpricedRow {
  user_id: string;
  turn_id: string;
  fal_conversation_id: string;
  request_ids: string;
  finished_at: number;
}

/** Final costs, plus the money held for messages that fal hasn't priced yet. */
export function spentUsd(db: DatabaseSync, userId: string): number {
  const row = db
    .prepare("SELECT COALESCE(SUM(COALESCE(cost_usd, held_usd)), 0) AS usd FROM spending WHERE user_id = ?")
    .get(userId) as { usd: number };
  return row.usd;
}

/** Null means no limit. */
export function spendLimit(db: DatabaseSync, userId: string): number | null {
  const row = db.prepare("SELECT spend_limit_usd AS usd FROM users WHERE id = ?").get(userId) as
    | { usd: number | null }
    | undefined;
  return row ? row.usd : 0;
}

export function setSpendLimit(db: DatabaseSync, userId: string, usd: number | null): void {
  db.prepare("UPDATE users SET spend_limit_usd = ? WHERE id = ?").run(usd, userId);
}

export function addHold(db: DatabaseSync, userId: string, turnId: string, usd: number): void {
  db.prepare("INSERT INTO spending (turn_id, user_id, held_usd, created_at) VALUES (?, ?, ?, ?)").run(
    turnId,
    userId,
    usd,
    Date.now(),
  );
}

/** The rest go by message alone: after a visitor signs in, their chat has a new owner but the spending doesn't. */
export function removeHold(db: DatabaseSync, turnId: string): void {
  db.prepare("DELETE FROM spending WHERE turn_id = ? AND cost_usd IS NULL").run(turnId);
}

export function setCost(db: DatabaseSync, turnId: string, usd: number): void {
  db.prepare("UPDATE spending SET cost_usd = ? WHERE turn_id = ?").run(usd, turnId);
}

/** Keeps what's needed to ask fal for the price later, even if the chat is deleted first. */
export function setUnpriced(
  db: DatabaseSync,
  turnId: string,
  run: { falConversationId: string; requestIds: string[] },
): void {
  db.prepare(
    `UPDATE spending SET fal_conversation_id = ?, request_ids = ?, finished_at = COALESCE(finished_at, ?)
     WHERE turn_id = ? AND cost_usd IS NULL`,
  ).run(run.falConversationId, JSON.stringify(run.requestIds), Date.now(), turnId);
}

export function payerOf(db: DatabaseSync, turnId: string): string | undefined {
  return (db.prepare("SELECT user_id FROM spending WHERE turn_id = ?").get(turnId) as { user_id: string } | undefined)
    ?.user_id;
}

/** Visitors share one budget, so for any of them this is every visitor's. */
export const unpriced = (db: DatabaseSync, userId: string) =>
  db
    .prepare("SELECT * FROM spending WHERE user_id LIKE ? AND cost_usd IS NULL AND finished_at IS NOT NULL")
    .all(isVisitor(userId) ? `${VISITOR_PREFIX}%` : userId) as unknown as UnpricedRow[];
