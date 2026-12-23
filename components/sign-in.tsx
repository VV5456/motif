"use client";

/* eslint-disable @next/next/no-img-element -- a small static file */
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ApiError, api } from "@/lib/client-api";
import { Button, Mark, buttonClass } from "./ui";

/** `ready` is false until the first account exists, when no username could work. */
export function SignIn({ ready }: { ready: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (form: FormData) => {
    setPending(true);
    setError(null);
    try {
      await api.signIn(String(form.get("username") ?? ""), String(form.get("password") ?? ""));
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't sign you in. Try again.");
      setPending(false);
    }
  };

  const field = "h-[52px] w-full rounded-[18px] bg-surface-2 px-5 text-[17px]";
  return (
    <main className="relative flex h-dvh flex-col overflow-y-auto">
      <div aria-hidden className="fixed inset-0">
        <img src="/mock/generic-2.jpg" alt="" className="h-full w-full object-cover" style={{ objectPosition: "60% 50%" }} />
        <div className="absolute inset-0 bg-background/60" />
      </div>
      <header className="relative flex shrink-0 items-center justify-between gap-4 p-4 sm:px-10 sm:pt-7">
        <span className="flex h-11 items-center gap-2.5 text-xl font-semibold tracking-tight">
          <Mark /> Motif
        </span>
        <Link href="/" className={buttonClass("glass")}>
          <ArrowLeft className="h-5 w-5" /> Back
        </Link>
      </header>
      <div className="relative flex flex-1 items-center justify-center p-4 pb-16">
        {/* method="post" keeps the password out of the address bar if this is sent before the page is ready. */}
        {!ready ? (
          <div className="flex w-full max-w-[480px] flex-col gap-5 rounded-[28px] bg-panel p-6 sm:p-8">
            <h1 className="text-[34px] leading-tight font-medium tracking-tight text-balance">
              No accounts have been set up yet
            </h1>
            <p className="text-muted-foreground">
              If you&apos;re running this copy of Motif, make the first account in a terminal, in the project folder:
            </p>
            <code className="rounded-[18px] bg-surface-2 px-5 py-4 font-mono text-[15px] break-words">
              npm run account add yourname none
            </code>
            <p className="text-muted-foreground">
              It asks for a password. &ldquo;none&rdquo; means no spending limit. Then reload this page to sign in.
            </p>
            <Link href="/" className={buttonClass("primary", "lg", "mt-1")}>
              Continue without signing in
            </Link>
          </div>
        ) : (
          <form
            method="post"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(new FormData(e.currentTarget));
            }}
            className="flex w-full max-w-[420px] flex-col gap-5 rounded-[28px] bg-panel p-6 sm:p-8"
          >
            <h1 className="text-[34px] leading-tight font-medium tracking-tight">Sign in</h1>
            <label className="flex flex-col gap-2 font-medium">
              Username
              <input
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                required
                maxLength={100}
                className={field}
              />
            </label>
            <label className="flex flex-col gap-2 font-medium">
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={200}
                className={field}
              />
            </label>
            {error ? (
              <p role="alert" className="text-danger">
                {error}
              </p>
            ) : null}
            <Button type="submit" size="lg" variant="primary" loading={pending} className="mt-1">
              Sign in
            </Button>
            <p className="text-[15px] text-muted-foreground">Accounts are given out by the person running Motif.</p>
          </form>
        )}
      </div>
    </main>
  );
}
