import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { currentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sign in to Motif" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return <LoginForm />;
}
