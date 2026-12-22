import { z } from "zod";
import { crossSiteError, jsonError } from "@/lib/http";
import { UploadError, saveFileUpload, saveUrlUpload } from "@/lib/uploads";

/** Multipart `file`, or JSON `{ url }`. Returns `{ attachmentId, kind, previewUrl }`. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  try {
    const type = request.headers.get("content-type") ?? "";
    const dto = type.includes("multipart/form-data")
      ? await fromForm(request)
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

async function fromForm(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new UploadError("No file was sent.");
  return saveFileUpload(file);
}

async function fromJson(request: Request) {
  const parsed = z.object({ url: z.string().max(2048) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new UploadError("Send a file or a link.");
  return saveUrlUpload(parsed.data.url);
}
