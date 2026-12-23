import { z } from "zod";
import { modeFor } from "@/lib/agent/gateway";
import { rememberVisitor, requireUser, type CurrentUser } from "@/lib/auth/session";
import { canAddPhotos } from "@/lib/config";
import { crossSiteError, jsonError, slowDown } from "@/lib/http";
import { describeError } from "@/lib/log";
import { countUpload } from "@/lib/rate-limit";
import { UploadError, saveFileUpload, saveUrlUpload } from "@/lib/uploads";

/** Multipart `file`, or JSON `{ url }`. Returns `{ attachmentId, kind, previewUrl }`. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const caller = await requireUser();
  if (caller instanceof Response) return caller;
  if (!canAddPhotos(caller)) return jsonError("Sign in to add your own photos.", 403, "sign_in");
  const user = await rememberVisitor(request, caller);
  const wait = countUpload(user.id);
  if (wait !== null) return slowDown("You're adding pictures too quickly.", wait);
  try {
    const type = request.headers.get("content-type") ?? "";
    const dto = type.includes("multipart/form-data")
      ? await fromForm(request, user)
      : await fromJson(request, user);
    return Response.json({
      attachmentId: dto.id,
      kind: dto.kind,
      previewUrl: dto.previewUrl,
      mimeType: dto.mimeType,
      name: dto.name,
    });
  } catch (err) {
    if (err instanceof UploadError) return jsonError(err.message, err.status);
    console.error("[uploads]", describeError(err));
    return jsonError("Upload failed. Try again.", 500);
  }
}

async function fromForm(request: Request, user: CurrentUser) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new UploadError("No file was sent.");
  return saveFileUpload(user.id, file, modeFor());
}

async function fromJson(request: Request, user: CurrentUser) {
  const parsed = z.object({ url: z.string().max(2048) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new UploadError("Send a file or a link.");
  return saveUrlUpload(user.id, parsed.data.url);
}
