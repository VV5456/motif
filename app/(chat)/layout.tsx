import { headers } from "next/headers";
import { ChatApp } from "@/components/chat-app";
import { currentUser } from "@/lib/auth/session";
import { configFor } from "@/lib/config";

// The chat shell lives in a shared layout so moving between "/" and "/c/[id]"
// never remounts it: live streams and the composer draft survive navigation.
// The page itself is open to everyone and holds no one's data: that all comes from the API, which
// checks who is asking.
export default async function ChatLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <ChatApp initial={configFor(await currentUser(), await headers())} />
      {children}
    </>
  );
}
