"use client";

import { Coffee, ImagePlus, Layers, Store } from "lucide-react";

export interface Example {
  id: string;
  icon: React.ReactNode;
  title: string;
  prompt: string;
  /** Attach the bundled sample photo first, so the edit flow works without a file. */
  attachSample?: boolean;
}

export const EXAMPLES: Example[] = [
  {
    id: "mug",
    icon: <Coffee className="h-4 w-4" />,
    title: "Product shot",
    prompt: "Product shot of a ceramic coffee mug on a marble counter",
  },
  {
    id: "bakery",
    icon: <Store className="h-4 w-4" />,
    title: "Social post",
    prompt: "Make something for my bakery's Instagram",
  },
  {
    id: "series",
    icon: <Layers className="h-4 w-4" />,
    title: "Matching set",
    prompt: "A hero shot of a coffee mug, then a matching version at night",
  },
  {
    id: "edit",
    icon: <ImagePlus className="h-4 w-4" />,
    title: "Edit a photo",
    prompt: "Remove the background and put it on a beach",
    attachSample: true,
  },
];

/** Show, don't explain: the examples teach what the app can do. */
export function EmptyState({
  onExample,
  disabled,
  children,
}: {
  onExample: (e: Example) => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 pb-16">
      <h1 className="text-center text-3xl font-semibold tracking-tight sm:text-4xl">
        What do you want to make?
      </h1>
      <p className="mt-3 text-center text-muted-foreground">
        Describe an image, or add a photo to change. I&apos;ll pick the model and ask only what matters.
      </p>
      <div className="mt-8">{children}</div>
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        {EXAMPLES.map((e) => (
          <button
            key={e.id}
            type="button"
            disabled={disabled}
            onClick={() => onExample(e)}
            className="group flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface/60 p-3 text-left transition hover:border-accent/60 hover:bg-surface disabled:opacity-50"
          >
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              {e.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-medium text-muted-foreground">
                {e.title}
                {e.attachSample ? " · uses a sample photo" : null}
              </span>
              <span className="block text-sm">{e.prompt}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
