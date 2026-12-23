import { bringVisitorChats, requireUser } from "@/lib/auth/session";
import { listConversations } from "@/lib/db/repository";

/** Chats for the sidebar, newest first. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  // Usually done at sign-in. This catches a chat that was still running then.
  await bringVisitorChats(user);
  return Response.json(listConversations(user.id));
}
