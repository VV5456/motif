"use client";

import { buttonClass, cn } from "./ui";

/** Be honest about demo mode: results are samples and no credits are used. */
export function DemoBadge({ glass, className }: { glass?: boolean; className?: string }) {
  return (
    <span className={cn("group relative", className)}>
      <button
        type="button"
        aria-describedby="demo-note"
        className={buttonClass(glass ? "glass" : "secondary", "md", "cursor-help")}
      >
        Demo mode
      </button>
      <span
        id="demo-note"
        role="tooltip"
        className="pointer-events-none invisible absolute top-full right-0 z-20 mt-2 w-60 rounded-[22px] bg-surface p-5 text-[15px] leading-normal opacity-0 shadow-xl shadow-black/40 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 sm:w-[300px]"
      >
        You&apos;re seeing sample pictures, and no credits are used. Add a FAL_KEY to .env.local and restart to make
        your own.
      </span>
    </span>
  );
}
