import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { requireUser } from "@/lib/auth/session";
import { dataDir } from "@/lib/db";
import { getArtifactByFalId, getAttachment, getConversation, type ArtifactRow } from "@/lib/db/repository";
import { crossSiteError, jsonError } from "@/lib/http";
import { describeError } from "@/lib/log";
import { deletePicture } from "@/lib/media/remove";

/**
 * Serves an archived artifact (by fal artifact id) or an uploaded attachment (by id).
 * Files are looked up in the database, never by a path from the request. If the local copy
 * isn't ready yet, it redirects to the remote URL; if neither exists, 404 (the UI shows
 * a "no longer available" placeholder). With ?download=1 an artifact is saved as a named file.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/media/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const artifact = getArtifactByFalId(user.id, id);
  const attachment = artifact ? undefined : getAttachment(user.id, id);
  const localPath = artifact?.local_path ?? attachment?.local_path ?? null;
  const mime = artifact?.mime_type ?? attachment?.mime_type ?? "application/octet-stream";

  const save = artifact && new URL(request.url).searchParams.has("download");
  const saveAs: Record<string, string> = save ? { "Content-Disposition": `attachment; filename="${fileName(user.id, artifact, mime)}"` } : {};

  if (localPath) {
    const full = path.join(/*turbopackIgnore: true*/ dataDir(), localPath);
    if (fs.existsSync(/*turbopackIgnore: true*/ full)) return serveFile(request, id, full, mime, saveAs);
  }
  const remote = artifact?.remote_url ?? attachment?.public_url;
  if (remote && save) {
    // A browser ignores "download" after a redirect to another site and would leave the app.
    const res = await fetch(new URL(remote, request.url)).catch(() => null);
    if (!res?.ok) return jsonError("Couldn't download this file. Try again in a moment.", 502);
    return new Response(res.body, { headers: { "Content-Type": mime, ...saveAs } });
  }
  if (remote) return Response.redirect(new URL(remote, request.url), 302);
  return jsonError("This file is no longer available.", 404);
}

/** Deletes one result for good. Photos someone added go with their chat. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/media/[id]">) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  try {
    if (!deletePicture(user.id, id)) return jsonError("Picture not found.", 404);
  } catch (err) {
    console.warn(`[delete] could not delete picture ${id}: ${describeError(err)}`);
    return jsonError("Couldn't delete that picture. Try again.", 500);
  }
  return Response.json({ ok: true });
}

/** Named after the chat, such as "a-red-bicycle-4d1g.png". */
function fileName(userId: string, artifact: ArtifactRow, mime: string): string {
  const title = getConversation(userId, artifact.conversation_id)?.title ?? "";
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4" }[mime];
  return `${slug || "motif"}-${artifact.fal_artifact_id.slice(-4)}${ext ? `.${ext}` : ""}`;
}

/** Streams a file, honouring Range so videos can seek. */
function serveFile(request: Request, id: string, file: string, mime: string, extra: Record<string, string>) {
  const size = fs.statSync(file).size;
  // A file never changes under its id.
  const etag = `"${id}"`;
  const headers = {
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    // The browser keeps its copy but asks each time, so it isn't shown after signing out.
    "Cache-Control": "private, no-cache",
    ETag: etag,
    // An SVG can hold scripts, which would run with this app's access if opened on its own.
    "Content-Security-Policy": "sandbox; script-src 'none'",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  const range = request.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  if (range && (range[1] || range[2])) {
    // "bytes=-500" means the last 500 bytes.
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const body = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
    return new Response(body, {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }
  const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(body, { headers: { ...headers, "Content-Length": String(size) } });
}
