import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../db";
import { describeError } from "../log";
import { setArtifactLocalPath, type ArtifactRow } from "../db/repository";
import { removeFile } from "./remove";

const EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
};

const inFlight = new Set<string>();

/**
 * Copies a generated file to data/media so history never depends on expiring fal URLs.
 * Mock artifacts point at /mock/... in public/; live ones are fetched over https.
 */
export async function archiveArtifact(userId: string, row: ArtifactRow): Promise<void> {
  if (row.local_path || !row.remote_url || inFlight.has(row.fal_artifact_id)) return;
  inFlight.add(row.fal_artifact_id);
  try {
    const ext = EXT[row.mime_type ?? ""] ?? path.extname(new URL(row.remote_url, "http://x").pathname) ?? "";
    const safeName = row.fal_artifact_id.replace(/[^a-zA-Z0-9_-]/g, "") + ext;
    const relative = path.join("media", safeName);
    const target = path.join(dataDir(), relative);

    if (row.remote_url.startsWith("/mock/")) {
      const publicDir = path.resolve("public");
      const source = path.resolve(publicDir, "." + row.remote_url);
      if (!source.startsWith(path.join(publicDir, "mock"))) return;
      await fs.copyFile(source, target);
    } else {
      const res = await fetch(row.remote_url);
      if (!res.ok) throw new Error(`download failed: ${res.status}`);
      await fs.writeFile(target, Buffer.from(await res.arrayBuffer()));
    }
    // Deleted in the meantime, on its own or with its chat.
    if (!setArtifactLocalPath(userId, row.fal_artifact_id, relative)) removeFile(relative);
  } catch (err) {
    // Not fatal: the media route falls back to the remote URL while it still works.
    console.warn(`[archiver] could not archive ${row.fal_artifact_id}: ${describeError(err)}`);
  } finally {
    inFlight.delete(row.fal_artifact_id);
  }
}
