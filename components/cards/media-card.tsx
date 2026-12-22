"use client";

/* eslint-disable @next/next/no-img-element -- media comes from our own API; next/image adds nothing here */
import { Download, ImageOff, Images, Pencil, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentArtifact } from "@/lib/agent/types";
import { artifactMedia, modelName } from "@/lib/agent/view";
import { downloadUrl, mediaUrl } from "@/lib/api-types";
import { Button, cn } from "../ui";

export interface ResultActions {
  onEdit: (artifact: AgentArtifact) => void;
  onReference: (artifact: AgentArtifact) => void;
}

const MAX_RETRIES = 3;

export const iconLink =
  "ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A new result loads from fal until our copy is saved, so one failed load isn't final. */
export function useMediaSrc(id: string) {
  const [tries, setTries] = useState(0);
  const file = mediaUrl(id);
  return {
    src: tries ? `${file}?retry=${tries}` : file,
    broken: tries > MAX_RETRIES,
    onError: () => setTimeout(() => setTries((n) => n + 1), 1500),
    retry: () => setTries(0),
  };
}

/** A result and its next steps. Still plays videos in older chats. */
export function MediaCard({
  artifact,
  actions,
  disabled,
  sample,
  fill,
}: {
  artifact: AgentArtifact;
  actions: ResultActions;
  disabled?: boolean;
  /** Demo result: say so on the image itself. */
  sample?: boolean;
  /** Fill the column, for results side by side. Otherwise the card hugs the image. */
  fill?: boolean;
}) {
  const { src, broken, onError, retry } = useMediaSrc(artifact.id);
  const [loaded, setLoaded] = useState(false);
  const [viewing, setViewing] = useState(false);
  const isVideo = artifactMedia(artifact) === "video";
  const model = modelName(artifact);
  const alt = model ? `Made with ${model}` : "Result";
  const waiting = !loaded && !broken && !isVideo;

  const buttons = (after?: () => void) => (
    <ResultButtons
      artifact={artifact}
      actions={actions}
      disabled={disabled || broken}
      canDownload={!broken}
      isVideo={isVideo}
      after={after}
    />
  );

  return (
    <figure
      className={cn(
        "appear relative overflow-hidden rounded-2xl border border-border bg-surface",
        fill || waiting || broken || isVideo ? "w-full" : "w-fit max-w-full min-w-[min(18rem,100%)]",
        !fill && "max-w-xl",
      )}
    >
      {sample && !broken ? (
        <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
          Sample
        </span>
      ) : null}
      {broken ? (
        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-3 bg-surface-2 text-sm text-muted-foreground">
          <ImageOff className="h-6 w-6" />
          This file is no longer available
          <Button size="sm" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : isVideo ? (
        <video
          src={src}
          controls
          playsInline
          loop
          preload="metadata"
          className="max-h-[520px] w-full bg-black object-contain"
          onError={onError}
        />
      ) : (
        <button
          type="button"
          aria-label="View full size"
          onClick={() => setViewing(true)}
          className={cn(
            "relative block w-full cursor-zoom-in bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
            waiting && "shimmer aspect-[4/3]",
          )}
        >
          <img
            src={src}
            alt={alt}
            className={cn(
              "mx-auto block max-w-full transition-opacity duration-300",
              fill ? "w-full" : "max-h-[min(520px,62dvh)]",
              waiting && "absolute inset-0 opacity-0",
            )}
            onLoad={() => setLoaded(true)}
            onError={onError}
          />
        </button>
      )}
      <figcaption className="flex items-center gap-0.5 p-1.5">{buttons()}</figcaption>
      {viewing ? (
        <Viewer src={src} alt={alt} onClose={() => setViewing(false)}>
          {buttons(() => setViewing(false))}
        </Viewer>
      ) : null}
    </figure>
  );
}

export function ResultButtons({
  artifact,
  actions,
  disabled,
  canDownload,
  isVideo,
  after,
}: {
  artifact: AgentArtifact;
  actions: ResultActions;
  disabled?: boolean;
  canDownload: boolean;
  isVideo: boolean;
  after?: () => void;
}) {
  const run = (action: (a: AgentArtifact) => void) => () => {
    // Close the viewer first, so the focus moves to the message box afterwards.
    after?.();
    setTimeout(() => action(artifact));
  };
  return (
    <>
      {!isVideo ? (
        <>
          <Button size="sm" variant="ghost" className="px-2.5" disabled={disabled} onClick={run(actions.onEdit)}>
            <Pencil className="h-3.5 w-3.5" />
            Edit this
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="px-2.5"
            title="Make a new image guided by this one"
            disabled={disabled}
            onClick={run(actions.onReference)}
          >
            <Images className="h-3.5 w-3.5" />
            Use as reference
          </Button>
        </>
      ) : null}
      {canDownload ? (
        <a
          href={downloadUrl(artifact.id)}
          download
          aria-label="Download"
          title="Download"
          className={iconLink}
        >
          <Download className="h-4 w-4" />
        </a>
      ) : null}
    </>
  );
}

/** The image at full size. A native dialog brings Escape, focus trapping and the backdrop. */
export function Viewer({
  src,
  alt,
  isVideo,
  onClose,
  children,
}: {
  src: string;
  alt: string;
  isVideo?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Full size image"
      onClose={onClose}
      onClick={(e) => {
        if (!(e.target as Element).closest("img, video, button, a")) onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-background/95 text-foreground backdrop:bg-black/60"
    >
      <div className="flex h-full flex-col gap-3 p-3 sm:p-6">
        <Button size="icon" variant="secondary" aria-label="Close" className="ml-auto" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
        <div className="flex min-h-0 flex-1 items-center justify-center">
          {isVideo ? (
            <video src={src} controls autoPlay loop playsInline className="max-h-full max-w-full rounded-lg" />
          ) : (
            <img src={src} alt={alt} className="max-h-full max-w-full rounded-lg object-contain" />
          )}
        </div>
        {children ? (
          <div className="mx-auto flex items-center gap-1 rounded-xl border border-border bg-surface p-1">{children}</div>
        ) : null}
      </div>
    </dialog>
  );
}

/** Holds the place of a result that's still being made. */
export function PendingCard({ fill }: { fill?: boolean }) {
  return (
    <div
      aria-hidden
      data-pending
      className={cn("shimmer aspect-[4/3] w-full rounded-2xl border border-border", !fill && "max-w-xl")}
    />
  );
}

/** A small labelled thumbnail of the input, shown next to an edit result. */
export function OriginalThumb({ src, kind }: { src: string; kind: "image" | "video" }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-border bg-surface">
      {kind === "video" ? (
        <video src={src} muted playsInline className="aspect-square w-full object-cover" />
      ) : (
        <img src={src} alt="Original" className="aspect-square w-full object-cover" />
      )}
      <figcaption className="px-2.5 py-1.5 text-xs text-muted-foreground">Original</figcaption>
    </figure>
  );
}
