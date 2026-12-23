"use client";

/* eslint-disable @next/next/no-img-element -- a small static file */
import { useState } from "react";
import { ApiError, api } from "@/lib/client-api";
import { Button, Mark } from "./ui";

export function LoginForm() {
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
      <header className="relative flex h-11 shrink-0 items-center gap-2.5 px-4 pt-8 text-xl font-semibold tracking-tight sm:px-10 sm:pt-12">
        <Mark /> Motif
      </header>
      <div className="relative flex flex-1 items-center justify-center p-4">
        {/* method="post" keeps the password out of the address bar if this is sent before the page is ready. */}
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
        </form>
      </div>
    </main>
  );
}
