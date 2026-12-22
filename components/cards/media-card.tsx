"use client";

/* eslint-disable @next/next/no-img-element -- media comes from our own API; next/image adds nothing here */
import { Download, ImageOff, Images, Pencil } from "lucide-react";
import { useState } from "react";
import type { AgentArtifact } from "@/lib/agent/types";
import { artifactMedia } from "@/lib/agent/view";
import { mediaUrl } from "@/lib/api-types";
import { Button, cn } from "../ui";

export interface ResultActions {
  onEdit: (artifact: AgentArtifact) => void;
  onReference: (artifact: AgentArtifact) => void;
}

const MAX_RETRIES = 3;

/** A result with the obvious next steps: Download, Edit this and Use as reference. Still plays videos in older chats. */
export function MediaCard({
  artifact,
  actions,
  disabled,
  compact,
}: {
  artifact: AgentArtifact;
  actions: ResultActions;
  disabled?: boolean;
  compact?: boolean;
}) {
  // A new result loads from fal until our copy is saved, so one failed load isn't final.
  const [tries, setTries] = useState(0);
  const broken = tries > MAX_RETRIES;
  const file = mediaUrl(artifact.id);
  const src = tries ? `${file}?retry=${tries}` : file;
  const onError = () => setTimeout(() => setTries((n) => n + 1), 1500);
  const isVideo = artifactMedia(artifact) === "video";
  const model = typeof artifact.metadata?.model === "string" ? artifact.metadata.model : null;

  return (
    <figure
      className={cn(
        "group overflow-hidden rounded-xl border border-border bg-surface",
        compact ? "w-full" : "w-full",
      )}
    >
      <div className="relative bg-surface-2">
        {model && !broken ? (
          <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] text-white backdrop-blur">
            {model}
          </span>
        ) : null}
        {broken ? (
          <div className="flex aspect-square flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ImageOff className="h-6 w-6" />
            This file is no longer available
          </div>
        ) : isVideo ? (
          <video
            src={src}
            controls
            playsInline
            loop
            preload="metadata"
            className="max-h-[480px] w-full bg-black object-contain"
            onError={onError}
          />
        ) : (
          <a href={src} target="_blank" rel="noreferrer" title="Open full size">
            <img
              src={src}
              alt={model ? `Generated with ${model}` : "Generated image"}
              className="max-h-[480px] w-full object-contain"
              onError={onError}
            />
          </a>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center gap-0.5 border-t border-border px-1.5 py-1.5">
        <a
          href={file}
          download
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
        >
          <Download className="h-4 w-4" />
          Download
        </a>
        {!isVideo ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              className="px-2"
              disabled={disabled || broken}
              onClick={() => actions.onEdit(artifact)}
            >
              <Pencil className="h-4 w-4" />
              Edit this
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="px-2"
              title="Make a new image guided by this one"
              disabled={disabled || broken}
              onClick={() => actions.onReference(artifact)}
            >
              <Images className="h-4 w-4" />
              Use as reference
            </Button>
          </>
        ) : null}
      </figcaption>
    </figure>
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
      <figcaption className="px-2 py-1.5 text-xs text-muted-foreground">Original</figcaption>
    </figure>
  );
}
