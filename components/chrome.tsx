"use client";

import { buttonClass, cn } from "./ui";

/** Says so while pictures are samples, so nobody takes them for real results. */
export function SampleBadge({ glass, className }: { glass?: boolean; className?: string }) {
  return (
    <span className={cn("group relative", className)}>
      <button
        type="button"
        aria-describedby="sample-note"
        className={buttonClass(glass ? "glass" : "secondary", "md", "cursor-help")}
      >
        Sample pictures
      </button>
      <span
        id="sample-note"
        role="tooltip"
        className="pointer-events-none invisible absolute top-full right-0 z-20 mt-2 w-60 rounded-[22px] bg-surface p-5 text-[15px] leading-normal opacity-0 shadow-xl shadow-black/40 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 sm:w-[300px]"
      >
        New chats show sample pictures for now, whatever you ask for. Real ones aren&apos;t being made.
      </span>
    </span>
  );
}
