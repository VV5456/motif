import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { dataDir } from "@/lib/db";
import { getArtifactByFalId, getAttachment } from "@/lib/db/repository";
import { jsonError } from "@/lib/http";

/**
 * Serves an archived artifact (by fal artifact id) or an uploaded attachment (by id).
 * Files are looked up in the database, never by a path from the request. If the local copy
 * isn't ready yet, it redirects to the remote URL; if neither exists, 404 (the UI shows
 * a "no longer available" placeholder).
 */
export async function GET(request: Request, ctx: RouteContext<"/api/media/[id]">) {
  const { id } = await ctx.params;
  const artifact = getArtifactByFalId(id);
  const attachment = artifact ? undefined : getAttachment(id);
  const localPath = artifact?.local_path ?? attachment?.local_path ?? null;
  const mime = artifact?.mime_type ?? attachment?.mime_type ?? "application/octet-stream";

  if (localPath) {
    const full = path.join(/*turbopackIgnore: true*/ dataDir(), localPath);
    if (fs.existsSync(/*turbopackIgnore: true*/ full)) return serveFile(request, full, mime);
  }
  const remote = artifact?.remote_url ?? attachment?.public_url;
  if (remote) return Response.redirect(new URL(remote, request.url), 302);
  return jsonError("This file is no longer available.", 404);
}

/** Streams a file, honouring Range so videos can seek. */
function serveFile(request: Request, file: string, mime: string) {
  const size = fs.statSync(file).size;
  const headers = {
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
  };
  const range = request.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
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
