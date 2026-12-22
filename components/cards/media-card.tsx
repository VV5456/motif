"use client";

/* eslint-disable @next/next/no-img-element -- media comes from our own API; next/image adds nothing here */
import { Download, ImageOff, Images, Pencil, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentArtifact } from "@/lib/agent/types";
import { artifactMedia, modelName } from "@/lib/agent/view";
import { downloadUrl, mediaUrl } from "@/lib/api-types";
import { Button, Tiles, buttonClass, cn, formatElapsed, useElapsed } from "../ui";

export interface ResultActions {
  onEdit: (artifact: AgentArtifact) => void;
  onReference: (artifact: AgentArtifact) => void;
}

const MAX_RETRIES = 3;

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

const PICTURE = "max-h-[min(560px,60dvh)] max-w-full rounded-[22px]";

/** A result and its next steps. Still plays videos in older chats. */
export function MediaCard({
  artifact,
  actions,
  disabled,
  sample,
  fill,
  original,
  onRegenerate,
}: {
  artifact: AgentArtifact;
  actions: ResultActions;
  disabled?: boolean;
  /** Demo result: say so on the image itself. */
  sample?: boolean;
  /** Fill the column, for results side by side. */
  fill?: boolean;
  /** What an edit started from, shown small beside it. */
  original?: React.ReactNode;
  /** Set when this is the message's only result. */
  onRegenerate?: () => void;
}) {
  const { src, broken, onError, retry } = useMediaSrc(artifact.id);
  const [loaded, setLoaded] = useState(false);
  const [viewing, setViewing] = useState(false);
  const isVideo = artifactMedia(artifact) === "video";
  const model = modelName(artifact);
  const alt = model ? `Made with ${model}` : "Result";
  const waiting = !loaded && !broken && !isVideo;
  const width = fill ? "w-full" : "w-full max-w-[440px]";

  return (
    <figure className="appear @container min-w-0">
      <div className="flex items-end gap-3.5">
        <div className={cn("relative min-w-0", (fill || waiting || broken || isVideo) && width)}>
          {broken ? (
            <div className="flex aspect-square w-full flex-col items-center justify-center gap-4 rounded-[22px] bg-panel text-muted-foreground">
              <ImageOff className="h-7 w-7" />
              This file is no longer available
              <Button onClick={retry}>Try again</Button>
            </div>
          ) : isVideo ? (
            <video
              src={src}
              controls
              playsInline
              loop
              preload="metadata"
              className={cn(PICTURE, "w-full bg-black object-contain")}
              onError={onError}
            />
          ) : (
            <button
              type="button"
              aria-label="View full size"
              onClick={() => setViewing(true)}
              className={cn(
                "relative block cursor-zoom-in rounded-[22px]",
                fill && "w-full",
                waiting && "aspect-square w-full animate-pulse bg-panel",
              )}
            >
              <img
                src={src}
                alt={alt}
                className={cn(
                  "block transition-opacity duration-300",
                  fill ? "w-full rounded-[22px]" : cn(PICTURE, "sm:max-w-[440px]"),
                  waiting && "absolute inset-0 opacity-0",
                )}
                onLoad={() => setLoaded(true)}
                onError={onError}
              />
            </button>
          )}
          {sample && !broken ? (
            <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-[rgb(20_22_24/0.74)] px-3 py-1 text-sm font-medium">
              Sample
            </span>
          ) : null}
        </div>
        {original}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-2">
        <ResultButtons
          artifact={artifact}
          actions={actions}
          disabled={disabled || broken}
          canDownload={!broken}
          isVideo={isVideo}
          onRegenerate={onRegenerate}
          busy={disabled}
        />
      </figcaption>
      {viewing ? (
        <Viewer src={src} alt={alt} onClose={() => setViewing(false)}>
          <ResultButtons
            glass
            artifact={artifact}
            actions={actions}
            disabled={disabled}
            canDownload
            isVideo={isVideo}
            after={() => setViewing(false)}
          />
        </Viewer>
      ) : null}
    </figure>
  );
}

// Buttons keep their words while there's room for them, and their icons always.
const ROOMY = "hidden @lg:inline";
const SNUG = "hidden @xs:inline";

export function ResultButtons({
  artifact,
  actions,
  disabled,
  busy,
  canDownload,
  isVideo,
  glass,
  after,
  onRegenerate,
}: {
  artifact: AgentArtifact;
  actions: ResultActions;
  disabled?: boolean;
  busy?: boolean;
  canDownload: boolean;
  isVideo: boolean;
  /** Sits on the picture. */
  glass?: boolean;
  after?: () => void;
  onRegenerate?: () => void;
}) {
  const run = (action: (a: AgentArtifact) => void) => () => {
    // Close the viewer first, so the focus moves to the message box afterwards.
    after?.();
    setTimeout(() => action(artifact));
  };
  const variant = glass ? "glass" : "secondary";
  const icon = "h-[18px] w-[18px]";
  return (
    <>
      {!isVideo ? (
        <Button
          variant={variant}
          className="min-w-11 px-3 @xs:px-4"
          aria-label="Edit this"
          title="Edit this"
          disabled={disabled}
          onClick={run(actions.onEdit)}
        >
          <Pencil className={icon} />
          <span className={SNUG}>Edit this</span>
        </Button>
      ) : null}
      {onRegenerate ? (
        <Button
          variant={variant}
          className="min-w-11 px-3 @lg:px-4"
          aria-label="Regenerate"
          title="Make another version of this"
          disabled={busy}
          onClick={onRegenerate}
        >
          <RotateCw className={icon} />
          <span className={ROOMY}>Regenerate</span>
        </Button>
      ) : null}
      {!isVideo ? (
        <Button
          variant={variant}
          className="min-w-11 px-3 @lg:px-4"
          aria-label="Use as reference"
          title="Use as reference: make a new picture guided by this one"
          disabled={disabled}
          onClick={run(actions.onReference)}
        >
          <Images className={icon} />
          <span className={ROOMY}>Use as reference</span>
        </Button>
      ) : null}
      {canDownload ? (
        <a
          href={downloadUrl(artifact.id)}
          download
          aria-label="Download"
          title="Download"
          className={buttonClass(variant, "icon")}
        >
          <Download className={icon} />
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
  const media = "max-h-full max-w-full object-contain";
  return (
    <dialog
      ref={ref}
      aria-label="Full size picture"
      onClose={onClose}
      onClick={(e) => {
        if (!(e.target as Element).closest("img, video, button, a")) onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black text-foreground"
    >
      <div className="flex h-full items-center justify-center">
        {isVideo ? (
          <video src={src} controls autoPlay loop playsInline className={media} />
        ) : (
          <img src={src} alt={alt} className={media} />
        )}
      </div>
      <div className="@container absolute inset-x-4 top-4 flex justify-end gap-2">
        {children}
        <Button size="icon" variant="glass" aria-label="Close" title="Close" onClick={onClose}>
          <X className="h-5 w-5" />
        </Button>
      </div>
    </dialog>
  );
}

/** Holds the place of a result that's still being made, over the picture it starts from if there is one. */
export function PendingCard({
  fill,
  label,
  since,
  from,
}: {
  fill?: boolean;
  /** What's happening. Said once when several are being made. */
  label: string | null;
  since: number | null;
  from?: string;
}) {
  return (
    <div
      data-pending
      className={cn(
        "relative w-full overflow-hidden rounded-[22px] bg-panel",
        !from && "aspect-square",
        !fill && "max-w-[440px]",
        from && "w-fit",
      )}
    >
      {from ? <img src={from} alt="" className={cn(PICTURE, "block opacity-30 sm:max-w-[440px]")} /> : null}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 p-4 text-center">
        <Tiles className="h-[72px] w-[72px]" />
        {label ? (
          <div>
            <p role="status" className="text-xl leading-snug font-medium tracking-tight text-balance">
              {label}
            </p>
            {since !== null ? <Elapsed since={since} /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Elapsed({ since }: { since: number }) {
  const s = useElapsed(since);
  return <p className="mt-1 h-6 text-[15px] tabular-nums text-muted-foreground">{s >= 2 ? formatElapsed(s) : null}</p>;
}

/** What an edit started from. */
export function OriginalThumb({ src, kind }: { src: string; kind: "image" | "video" }) {
  const thumb = "h-[72px] w-[72px] rounded-2xl object-cover sm:h-[88px] sm:w-[88px]";
  return (
    <figure className="shrink-0">
      {kind === "video" ? (
        <video src={src} muted playsInline className={thumb} />
      ) : (
        <img src={src} alt="Original" className={thumb} />
      )}
      <figcaption className="mt-1 text-sm text-muted-foreground">Original</figcaption>
    </figure>
  );
}
