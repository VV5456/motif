import "server-only";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "./open";

export { GUEST_ID, dataDir } from "./open";

const globalForDb = globalThis as unknown as { __db?: DatabaseSync };

export function db(): DatabaseSync {
  if (globalForDb.__db) return globalForDb.__db;
  const conn = openDatabase();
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
