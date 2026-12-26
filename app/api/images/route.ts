import { z } from "zod";
import type { ImagesDTO } from "@/lib/api-types";
import { bringVisitorChats, requireUser } from "@/lib/auth/session";
import { listImages } from "@/lib/db/repository";
import { jsonError } from "@/lib/http";

const PAGE = 30;
/** The last picture already shown. */
const After = z.object({ createdAt: z.coerce.number().int(), id: z.string().min(1) });

/** Pictures from all of someone's chats, newest first, a page at a time. */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const after = Object.keys(query).length > 0 ? After.safeParse(query) : null;
  if (after && !after.success) return jsonError("Invalid request.", 400);
  // As for the chat list: a chat that was still running at sign-in may not have moved yet.
  await bringVisitorChats(user);
  // One extra shows whether there's another page.
  const found = listImages(user.id, PAGE + 1, after?.data);
  return Response.json({ images: found.slice(0, PAGE), more: found.length > PAGE } satisfies ImagesDTO);
}
