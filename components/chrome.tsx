"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Button } from "./ui";

const noop = () => () => {};

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  // Only render the icon after hydration; the theme isn't known on the server.
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const dark = resolvedTheme !== "light";
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {mounted ? dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" /> : null}
    </Button>
  );
}

/** Be honest about demo mode: results are samples and no credits are used. */
export function DemoBadge() {
  return (
    <span
      className="group relative inline-flex items-center gap-1.5 cursor-help rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-muted-foreground"
      tabIndex={0}
    >
      Demo mode
      <span className="pointer-events-none absolute top-full right-0 z-20 mt-2 w-64 rounded-lg border border-border bg-surface p-3 text-xs font-normal text-foreground opacity-0 shadow-lg transition group-hover:opacity-100 group-focus:opacity-100">
        You&apos;re seeing sample images, and no credits are used. Add a FAL_KEY to <code>.env.local</code>{" "}
        and restart to generate for real.
      </span>
    </span>
  );
}
