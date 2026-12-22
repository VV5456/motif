import "server-only";
// Node's built-in SQLite: no native build step, so 'npm install' works on any machine.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export function dataDir(): string {
  // Runtime data, not source: tell the bundler not to trace it.
  return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR ?? "./data");
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id                  TEXT PRIMARY KEY,
  title               TEXT,
  fal_conversation_id TEXT,
  mode                TEXT NOT NULL,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS turns (
  id                 TEXT PRIMARY KEY,
  conversation_id    TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  input_json         TEXT NOT NULL,
  response_id        TEXT,
  idempotency_key    TEXT NOT NULL,
  status             TEXT NOT NULL,
  last_snapshot_json TEXT,
  error_message      TEXT,
  cost_usd           REAL,
  created_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS turns_conversation ON turns(conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS turns_response ON turns(response_id);

CREATE TABLE IF NOT EXISTS attachments (
  id          TEXT PRIMARY KEY,
  turn_id     TEXT REFERENCES turns(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  local_path  TEXT,
  public_url  TEXT,
  mime_type   TEXT,
  name        TEXT,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS artifacts (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  turn_id         TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  fal_artifact_id TEXT NOT NULL UNIQUE,
  media_type      TEXT NOT NULL,
  mime_type       TEXT,
  remote_url      TEXT,
  local_path      TEXT,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS artifacts_conversation ON artifacts(conversation_id, created_at);
`;

const globalForDb = globalThis as unknown as { __db?: DatabaseSync };

export function db(): DatabaseSync {
  if (globalForDb.__db) return globalForDb.__db;
  const dir = dataDir();
  fs.mkdirSync(path.join(dir, "media"), { recursive: true });
  fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
  const conn = new DatabaseSync(path.join(dir, "app.db"));
  conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  conn.exec(SCHEMA);
  // Mock runs live in memory, so a restart loses them: mark them interrupted and let
  // the UI offer Retry. Live runs survive on fal and are resumed by reopening the stream.
  // The exception is a message the app was still sending: with no run id there is nothing to
  // resume, and leaving it "running" would lock the chat.
  conn
    .prepare(
      `UPDATE turns SET status = 'interrupted' WHERE status IN ('running', 'waiting')
         AND (response_id IS NULL OR conversation_id IN (SELECT id FROM conversations WHERE mode = 'mock'))`,
    )
    .run();
  globalForDb.__db = conn;
  return conn;
}
