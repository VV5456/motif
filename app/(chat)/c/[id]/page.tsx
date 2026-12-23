import { requirePageUser } from "@/lib/auth/session";

// An existing chat; the (chat) layout reads the id from the URL and loads it.
export default async function ConversationPage() {
  await requirePageUser();
  return null;
}
