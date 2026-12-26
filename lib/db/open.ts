// Opens the database and brings it up to date. The app and the account command both use it, so it
// must stay free of "server-only" and of anything that touches runs in progress.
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
  created_at      INTEGER NOT NULL,
  deleted_at      INTEGER
);
CREATE INDEX IF NOT EXISTS artifacts_conversation ON artifacts(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  spend_limit_usd REAL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS spending (
  turn_id             TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL,
  held_usd            REAL NOT NULL,
  cost_usd            REAL,
  fal_conversation_id TEXT,
  request_ids         TEXT,
  created_at          INTEGER NOT NULL,
  finished_at         INTEGER
);
CREATE INDEX IF NOT EXISTS spending_user ON spending(user_id);

CREATE TABLE IF NOT EXISTS free_photos (
  turn_id      TEXT PRIMARY KEY,
  visitor_id   TEXT NOT NULL,
  address_hash TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);
`;

/** Owns chats from before accounts existed. Nobody sees them until the first account takes them over. */
export const GUEST_ID = "guest";

/** Chats and uploads from before accounts existed go to the guest, after a copy is saved. */
function addOwners(conn: DatabaseSync, dir: string) {
  const missing = (["conversations", "attachments"] as const).filter(
    (table) => !conn.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === "user_id"),
  );
  if (missing.length > 0 && conn.prepare("SELECT 1 FROM conversations LIMIT 1").get()) {
    conn.prepare("VACUUM INTO ?").run(path.join(dir, `app-before-accounts-${Date.now()}.db`));
  }
  for (const table of missing) {
    conn.exec(`ALTER TABLE ${table} ADD COLUMN user_id TEXT NOT NULL DEFAULT '${GUEST_ID}'`);
  }
  conn.exec("CREATE INDEX IF NOT EXISTS conversations_user ON conversations(user_id, updated_at)");
}

/** For databases from before single pictures could be deleted. */
function addDeletedAt(conn: DatabaseSync) {
  const columns = conn.prepare("PRAGMA table_info(artifacts)").all();
  if (!columns.some((column) => column.name === "deleted_at")) {
    conn.exec("ALTER TABLE artifacts ADD COLUMN deleted_at INTEGER");
  }
}

export function openDatabase(): DatabaseSync {
  const dir = dataDir();
  fs.mkdirSync(path.join(dir, "media"), { recursive: true });
  fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
  const conn = new DatabaseSync(path.join(dir, "app.db"));
  // The account command can write while the app runs, so wait for a lock instead of failing.
  conn.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  conn.exec(SCHEMA);
  addOwners(conn, dir);
  addDeletedAt(conn);
  return conn;
}
