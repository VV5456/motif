// Visitors who haven't signed in: their free photo, and moving what they made into an account.
import type { DatabaseSync } from "node:sqlite";

const DAY_MS = 24 * 60 * 60_000;
/** A home, an office or a mobile network can put many people on one address, so it gets a few a day. */
const PHOTOS_PER_ADDRESS = 5;
/** A run open this long has lost its connection, so nothing is still writing to its chat. */
const STALE_RUN_MS = 30 * 60_000;
/** Visitors often leave a question unanswered. After this long, the money held for it is let go. */
const HOLD_MS = 60 * 60_000;

/** Each visitor has their own id, unlike GUEST_ID, which only owns chats from before accounts. */
export const VISITOR_PREFIX = "guest-";
export const isVisitor = (userId: string) => userId.startsWith(VISITOR_PREFIX);

/** Whether this browser has had its free photo in the last day. */
export function hadFreePhoto(db: DatabaseSync, visitorId: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM free_photos WHERE created_at > ? AND visitor_id = ? LIMIT 1")
    .get(Date.now() - DAY_MS, visitorId);
}

/** Whether everyone at this address together has had all its free photos in the last day. */
export function addressUsedUp(db: DatabaseSync, addressHash: string): boolean {
  const row = db
    .prepare("SELECT COUNT(*) AS taken FROM free_photos WHERE created_at > ? AND address_hash = ?")
    .get(Date.now() - DAY_MS, addressHash) as { taken: number };
  return row.taken >= PHOTOS_PER_ADDRESS;
}

export function takeFreePhoto(db: DatabaseSync, p: { turnId: string; visitorId: string; addressHash: string }): void {
  db.prepare("DELETE FROM free_photos WHERE created_at <= ?").run(Date.now() - DAY_MS);
  db.prepare("INSERT INTO free_photos (turn_id, visitor_id, address_hash, created_at) VALUES (?, ?, ?, ?)").run(
    p.turnId,
    p.visitorId,
    p.addressHash,
    Date.now(),
  );
}

/** Nothing was made, so it doesn't count. */
export function giveBackFreePhoto(db: DatabaseSync, turnId: string): void {
  db.prepare("DELETE FROM free_photos WHERE turn_id = ?").run(turnId);
}

/** What all free photos have cost so far, including ones later moved into an account. */
export function freeSpentUsd(db: DatabaseSync): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(cost_usd,
         CASE WHEN finished_at IS NULL AND created_at <= ? THEN 0 ELSE held_usd END)), 0) AS usd
       FROM spending WHERE user_id LIKE ?`,
    )
    .get(Date.now() - HOLD_MS, `${VISITOR_PREFIX}%`) as { usd: number };
  return row.usd;
}

export const holdLapsed = (db: DatabaseSync, turnId: string) =>
  !!db
    .prepare("SELECT 1 FROM spending WHERE turn_id = ? AND cost_usd IS NULL AND finished_at IS NULL AND created_at <= ?")
    .get(turnId, Date.now() - HOLD_MS);

export function renewHold(db: DatabaseSync, turnId: string): void {
  db.prepare("UPDATE spending SET created_at = ? WHERE turn_id = ? AND cost_usd IS NULL").run(Date.now(), turnId);
}

/**
 * Gives a visitor's chats to the account they signed in to. A chat with a run in progress, or a
 * picture still being saved, is being written to under the old owner, so it waits. Returns whether
 * anything is left to move.
 */
export function moveToAccount(db: DatabaseSync, visitorId: string, userId: string): boolean {
  const recent = Date.now() - STALE_RUN_MS;
  db.prepare(
    `UPDATE conversations SET user_id = ? WHERE user_id = ?
       AND id NOT IN (SELECT conversation_id FROM turns WHERE status = 'running' AND created_at > ?)
       AND id NOT IN (SELECT conversation_id FROM artifacts
         WHERE local_path IS NULL AND deleted_at IS NULL AND created_at > ?)`,
  ).run(userId, visitorId, recent, recent);
  db.prepare(
    `UPDATE attachments SET user_id = ? WHERE user_id = ? AND (turn_id IS NULL OR turn_id IN
       (SELECT t.id FROM turns t JOIN conversations c ON c.id = t.conversation_id WHERE c.user_id = ?))`,
  ).run(userId, visitorId, userId);
  return !!db.prepare("SELECT 1 FROM conversations WHERE user_id = ? LIMIT 1").get(visitorId);
}
