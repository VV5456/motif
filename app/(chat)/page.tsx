import { requirePageUser } from "@/lib/auth/session";

// The new-chat view is rendered by the (chat) layout.
export default async function NewChatPage() {
  await requirePageUser();
  return null;
}
