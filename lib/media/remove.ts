import "server-only";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../db";
import { chatFiles, deleteConversation, getArtifactByFalId, markArtifactDeleted } from "../db/repository";

// The file goes before its row, so if that fails the picture is still listed and can be tried again.
// Nothing here waits, so a picture can't finish saving halfway through.

/** Deletes one result for good. False if this user has no such picture. */
export function deletePicture(userId: string, falArtifactId: string): boolean {
  const row = getArtifactByFalId(userId, falArtifactId);
  if (!row) return false;
  removeFile(row.local_path);
  markArtifactDeleted(userId, falArtifactId);
  return true;
}

/** Deletes a chat with its results and the photos added to it. */
export function deleteChat(userId: string, conversationId: string): void {
  chatFiles(userId, conversationId).forEach(removeFile);
  deleteConversation(userId, conversationId);
}

/** Only ever removes a file from our own picture folders. */
export function removeFile(localPath: string | null): void {
  if (!localPath) return;
  const file = path.resolve(/*turbopackIgnore: true*/ dataDir(), localPath);
  const folder = path.dirname(file);
  if (!["media", "uploads"].some((name) => folder === path.join(dataDir(), name))) return;
  // Windows can hold a file for a moment while it's being read.
  fs.rmSync(/*turbopackIgnore: true*/ file, { force: true, maxRetries: 5, retryDelay: 50 });
}
