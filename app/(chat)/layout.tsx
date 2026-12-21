import { ChatApp } from "@/components/chat-app";

// The chat shell lives in a shared layout so moving between "/" and "/c/[id]"
// never remounts it: live streams and the composer draft survive navigation.
export default function ChatLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <ChatApp />
      {children}
    </>
  );
}
