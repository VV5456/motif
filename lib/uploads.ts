import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { getGateway } from "./agent/gateway";
import type { AttachmentDTO } from "./api-types";
import { dataDir } from "./db";
import { attachmentDTO, createAttachment, getAttachment } from "./db/repository";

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
export async function saveFileUpload(file: File): Promise<AttachmentDTO> {
  const mime = file.type || "application/octet-stream";
  const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : null;
  if (!kind) throw new UploadError("Only images and videos can be attached.");
  if (file.size > maxBytes()) {
    throw new UploadError(`That file is over ${process.env.MAX_UPLOAD_MB ?? 50} MB. Try a smaller one.`);
  }
  const id = `att_${crypto.randomUUID().replace(/-/g, "")}`;
  const ext = path.extname(file.name).replace(/[^.a-zA-Z0-9]/g, "").slice(0, 6);
  const relative = path.join("uploads", id + ext);
  await fs.writeFile(path.join(dataDir(), relative), Buffer.from(await file.arrayBuffer()));

  let publicUrl: string | null = null;
  try {
    publicUrl = await getGateway().uploadPublic(file);
  } catch (err) {
    console.warn("[uploads] fal storage upload failed:", err);
    throw new UploadError("Couldn't upload that file to fal. Check your connection and try again.", 502);
  }

  createAttachment({
    id,
    kind,
    local_path: relative,
    public_url: publicUrl,
    mime_type: mime,
    name: file.name.slice(0, 200),
  });
  return attachmentDTO(getAttachment(id)!);
}

/** A pasted link. Only http(s); the server never fetches it, fal does. */
export function saveUrlUpload(raw: string): AttachmentDTO {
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
  const mime = /\.(mp4|webm|mov)$/.test(lower)
    ? "video/mp4"
    : /\.(png|jpe?g|webp|gif|avif)$/.test(lower)
      ? "image/*"
      : null;
  createAttachment({
    id,
    kind: "url",
    local_path: null,
    public_url: url.toString(),
    mime_type: mime,
    name: url.hostname + url.pathname.slice(0, 80),
  });
  return attachmentDTO(getAttachment(id)!);
}
