import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { noteLiveError } from "./agent/availability";
import { getGateway } from "./agent/gateway";
import type { AgentMode } from "./agent/types";
import type { AttachmentDTO } from "./api-types";
import { dataDir, db } from "./db";
import { attachmentDTO, createAttachment, getAttachment } from "./db/repository";
import { agentErrorMessage } from "./http";
import { describeError } from "./log";

export class UploadError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const maxBytes = () => Number(process.env.MAX_UPLOAD_MB ?? "50") * 1024 * 1024;

/** Saves a file locally; in live mode also uploads it to fal storage for a public URL. */
export async function saveFileUpload(userId: string, file: File, mode: AgentMode): Promise<AttachmentDTO> {
  const mime = file.type || "application/octet-stream";
  if (!mime.startsWith("image/")) throw new UploadError("Only images can be attached.");
  if (file.size > maxBytes()) {
    throw new UploadError(`That file is over ${process.env.MAX_UPLOAD_MB ?? 50} MB. Try a smaller one.`);
  }
  const id = `att_${crypto.randomUUID().replace(/-/g, "")}`;
  const ext = path.extname(file.name).replace(/[^.a-zA-Z0-9]/g, "").slice(0, 6);
  const relative = path.join("uploads", id + ext);
  db(); // Makes the data folders if this is the first thing the app does.
  await fs.writeFile(path.join(dataDir(), relative), Buffer.from(await file.arrayBuffer()));

  let publicUrl: string | null = null;
  try {
    publicUrl = await getGateway(mode).uploadPublic(file);
  } catch (err) {
    console.warn("[uploads] fal storage upload failed:", describeError(err));
    if (mode === "live") await noteLiveError(err);
    const { message, status, code } = agentErrorMessage(err);
    throw new UploadError(
      code === "transport" || code === "paused" ? "Couldn't add that picture. Remove it and add it again." : message,
      status,
    );
  }

  createAttachment(userId, {
    id,
    kind: "image",
    local_path: relative,
    public_url: publicUrl,
    mime_type: mime,
    name: file.name.slice(0, 200),
  });
  return attachmentDTO(getAttachment(userId, id)!);
}

/** A pasted link. Only http(s); the server never fetches it, fal does. */
export function saveUrlUpload(userId: string, raw: string): AttachmentDTO {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UploadError("That doesn't look like a link.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UploadError("Links must start with http:// or https://.");
  }
  const id = `att_${crypto.randomUUID().replace(/-/g, "")}`;
  const lower = url.pathname.toLowerCase();
  if (/\.(mp4|webm|mov)$/.test(lower)) throw new UploadError("Only images can be attached.");
  const mime = /\.(png|jpe?g|webp|gif|avif)$/.test(lower) ? "image/*" : null;
  createAttachment(userId, {
    id,
    kind: "url",
    local_path: null,
    public_url: url.toString(),
    mime_type: mime,
    name: url.hostname + url.pathname.slice(0, 80),
  });
  return attachmentDTO(getAttachment(userId, id)!);
}
