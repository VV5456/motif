import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import {
  activeTurn,
  conversationDTO,
  deleteConversation,
  getConversation,
  renameConversation,
} from "@/lib/db/repository";
import { crossSiteError, jsonError } from "@/lib/http";

/** One chat with its turns; media is addressed through /api/media. */
export async function GET(_request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const dto = conversationDTO(user.id, id);
  return dto ? Response.json(dto) : jsonError("Chat not found.", 404);
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!getConversation(user.id, id)) return jsonError("Chat not found.", 404);
  const parsed = z
    .object({ title: z.string().trim().min(1).max(80) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Give the chat a name.", 400);
  renameConversation(user.id, id, parsed.data.title);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!getConversation(user.id, id)) return jsonError("Chat not found.", 404);
  if (activeTurn(user.id, id)) return jsonError("Stop the running request before deleting this chat.", 409);
  deleteConversation(user.id, id);
  return Response.json({ ok: true });
}
