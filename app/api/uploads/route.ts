import { z } from "zod";
import { modeFor } from "@/lib/agent/gateway";
import type { AgentMode } from "@/lib/agent/types";
import { requireUser } from "@/lib/auth/session";
import { crossSiteError, jsonError } from "@/lib/http";
import { UploadError, saveFileUpload, saveUrlUpload } from "@/lib/uploads";

/** Multipart `file`, or JSON `{ url }`. Returns `{ attachmentId, kind, previewUrl }`. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const type = request.headers.get("content-type") ?? "";
    const dto = type.includes("multipart/form-data")
      ? await fromForm(request, modeFor(user))
      : await fromJson(request);
    return Response.json({
      attachmentId: dto.id,
      kind: dto.kind,
      previewUrl: dto.previewUrl,
      mimeType: dto.mimeType,
      name: dto.name,
    });
  } catch (err) {
    if (err instanceof UploadError) return jsonError(err.message, err.status);
    console.error("[uploads]", err);
    return jsonError("Upload failed. Try again.", 500);
  }
}

async function fromForm(request: Request, mode: AgentMode) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new UploadError("No file was sent.");
  return saveFileUpload(file, mode);
}

async function fromJson(request: Request) {
  const parsed = z.object({ url: z.string().max(2048) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new UploadError("Send a file or a link.");
  return saveUrlUpload(parsed.data.url);
}
