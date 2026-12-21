import { listConversations } from "@/lib/db/repository";

/** Chats for the sidebar, newest first. */
export async function GET() {
  return Response.json(listConversations());
}
