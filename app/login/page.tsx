import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignIn } from "@/components/sign-in";
import { currentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { hasUsers } from "@/lib/db/accounts";

export const metadata: Metadata = { title: "Sign in to Motif" };

export default async function LoginPage() {
  if ((await currentUser()).username !== null) redirect("/");
  return <SignIn ready={hasUsers(db())} />;
}
