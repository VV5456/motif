import { ChatApp } from "@/components/chat-app";
import { requirePageUser } from "@/lib/auth/session";

// The chat shell lives in a shared layout so moving between "/" and "/c/[id]"
// never remounts it: live streams and the composer draft survive navigation.
// Each page checks for a user too, because a layout doesn't run again on navigation.
export default async function ChatLayout({ children }: LayoutProps<"/">) {
  await requirePageUser();
  return (
    <>
      <ChatApp />
      {children}
    </>
  );
}
