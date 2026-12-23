// Accounts and sessions. Every function takes the connection, so the account command can use them too.
import type { DatabaseSync } from "node:sqlite";
import { GUEST_ID } from "./open";

export interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  /** Null means no limit. */
  spend_limit_usd: number | null;
  created_at: number;
}

export const findUser = (db: DatabaseSync, username: string) =>
  db.prepare("SELECT * FROM users WHERE username = ?").get(username) as UserRow | undefined;

export const listUsers = (db: DatabaseSync) =>
  db.prepare("SELECT * FROM users ORDER BY created_at").all() as unknown as UserRow[];

/** With no accounts the app is open to anyone, but only makes sample pictures. */
export const hasUsers = (db: DatabaseSync) => !!db.prepare("SELECT 1 FROM users LIMIT 1").get();

/** The first account takes over what was made before there were any. Returns how many chats that was. */
export function addUser(db: DatabaseSync, user: { username: string; passwordHash: string; spendLimitUsd: number | null }): number {
  const id = crypto.randomUUID();
  db.exec("BEGIN IMMEDIATE");
  try {
    const first = !hasUsers(db);
    db.prepare("INSERT INTO users (id, username, password_hash, spend_limit_usd, created_at) VALUES (?, ?, ?, ?, ?)").run(
      id,
      user.username,
      user.passwordHash,
      user.spendLimitUsd,
      Date.now(),
    );
    let chats = 0;
    if (first) {
      chats = Number(db.prepare("UPDATE conversations SET user_id = ? WHERE user_id = ?").run(id, GUEST_ID).changes);
      db.prepare("UPDATE attachments SET user_id = ? WHERE user_id = ?").run(id, GUEST_ID);
    }
    db.exec("COMMIT");
    return chats;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Also signs the account out everywhere. */
export function setPassword(db: DatabaseSync, userId: string, passwordHash: string): void {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function addSession(db: DatabaseSync, s: { tokenHash: string; userId: string; expiresAt: number }): void {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    s.tokenHash,
    s.userId,
    Date.now(),
    s.expiresAt,
  );
}

export const sessionUser = (db: DatabaseSync, tokenHash: string) =>
  db
    .prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?")
    .get(tokenHash, Date.now()) as UserRow | undefined;

export function removeSession(db: DatabaseSync, tokenHash: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}
