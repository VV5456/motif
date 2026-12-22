"use client";

/* eslint-disable @next/next/no-img-element -- small static files */

export interface Example {
  id: string;
  title: string;
  prompt: string;
  /** A result this example can lead to. */
  image: string;
  /** Attach this bundled photo first, so the edit flow works without a file. */
  attach?: string;
}

export const EXAMPLES: Example[] = [
  {
    id: "mug",
    title: "Product shot",
    prompt: "Product shot of a ceramic coffee mug on a marble counter",
    image: "/mock/mug-2.jpg",
  },
  {
    id: "poster",
    title: "Event poster",
    prompt: "Make a poster for my event",
    image: "/mock/poster-2.jpg",
  },
  {
    id: "series",
    title: "Matching set",
    prompt: "A hero shot of a coffee mug, then a matching version at night",
    image: "/mock/night.jpg",
  },
  {
    id: "edit",
    title: "Edit a photo",
    prompt: "Make this mug red",
    image: "/mock/mug-red.jpg",
    attach: "/mock/mug-1.jpg",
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
    <div className="mx-auto my-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-center text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        What do you want to make?
      </h1>
      <p className="mt-3 text-center text-balance text-muted-foreground">
        Describe an image, or start from a photo. If something important is missing, I&apos;ll ask.
      </p>
      <div className="mt-8">{children}</div>
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {EXAMPLES.map((e) => (
          <button
            key={e.id}
            type="button"
            disabled={disabled}
            onClick={() => onExample(e)}
            className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-border bg-surface text-left transition hover:border-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            <span className="block aspect-[4/3] w-full overflow-hidden bg-surface-2">
              <img
                src={e.image}
                alt=""
                className="h-full w-full object-cover object-bottom transition-transform duration-500 group-hover:scale-[1.04]"
              />
            </span>
            <span className="block px-3 py-2.5">
              <span className="block text-sm font-medium">{e.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                {e.prompt}
                {e.attach ? " (uses a sample photo)" : null}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
