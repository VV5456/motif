"use client";

/* eslint-disable @next/next/no-img-element -- media comes from our own API */
import { Download, ImageOff, Play, X } from "lucide-react";
import { useState } from "react";
import type { AgentArtifact } from "@/lib/agent/types";
import { artifactMedia, modelName } from "@/lib/agent/view";
import type { AttachmentDTO } from "@/lib/api-types";
import { ResultButtons, Viewer, iconLink, useMediaSrc, type ResultActions } from "./cards/media-card";
import { Button, cn } from "./ui";

/** Everything made in or added to the open chat. */
export function MediaPanel({
  results,
  uploads,
  loading,
  sample,
  busy,
  actions,
  onClose,
}: {
  results: AgentArtifact[];
  uploads: AttachmentDTO[];
  loading: boolean;
  /** Demo results: say so. */
  sample: boolean;
  busy: boolean;
  actions: ResultActions;
  onClose: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between pr-3 pl-4">
        <h2 className="text-sm font-medium">Media</h2>
        <Button size="icon" variant="ghost" aria-label="Close media" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pb-4">
        {loading ? (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="shimmer aspect-square rounded-xl" />
            ))}
          </div>
        ) : results.length + uploads.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Images made in this chat will appear here, along with any photos you add.
          </p>
        ) : null}
        {results.length > 0 ? (
          <Section title={sample ? "Made in this chat (samples)" : "Made in this chat"} count={results.length}>
            {results.map((a) => {
              const model = modelName(a);
              const isVideo = artifactMedia(a) === "video";
              return (
                <Thumb key={a.id} id={a.id} isVideo={isVideo} label={model ? `Made with ${model}` : "Result"}>
                  {(close) => (
                    <ResultButtons artifact={a} actions={actions} disabled={busy} canDownload isVideo={isVideo} after={close} />
                  )}
                </Thumb>
              );
            })}
          </Section>
        ) : null}
        {uploads.length > 0 ? (
          <Section title="Added by you" count={uploads.length}>
            {uploads.map((u) => (
              <Thumb key={u.id} id={u.id} isVideo={u.kind === "video"} label={u.name ?? "Your photo"}>
                {() =>
                  // A linked image lives on another site, where a download would leave the app.
                  u.kind === "url" ? null : (
                    <a href={u.previewUrl} download={u.name ?? true} aria-label="Download" title="Download" className={iconLink}>
                      <Download className="h-4 w-4" />
                    </a>
                  )
                }
              </Thumb>
            ))}
          </Section>
        ) : null}
      </div>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">
        {title} <span className="tabular-nums">· {count}</span>
      </h3>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </section>
  );
}

function Thumb({
  id,
  isVideo,
  label,
  children,
}: {
  id: string;
  isVideo: boolean;
  label: string;
  /** What can be done with it, shown under the full-size view. */
  children: (close: () => void) => React.ReactNode;
}) {
  const { src, broken, onError, retry } = useMediaSrc(id);
  const [loaded, setLoaded] = useState(false);
  const [viewing, setViewing] = useState(false);
  const close = () => setViewing(false);
  if (broken) {
    return (
      <button
        type="button"
        onClick={retry}
        className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-2 text-xs text-muted-foreground"
      >
        <ImageOff className="h-5 w-5" />
        Try again
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-label={`View: ${label}`}
        title={label}
        onClick={() => setViewing(true)}
        className={cn(
          "relative aspect-square cursor-zoom-in overflow-hidden rounded-xl border border-border bg-surface-2 transition hover:border-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          !loaded && "shimmer",
        )}
      >
        {isVideo ? (
          <>
            <video
              src={src}
              muted
              playsInline
              preload="metadata"
              className="h-full w-full object-cover"
              onLoadedMetadata={() => setLoaded(true)}
              onError={onError}
            />
            <Play className="absolute inset-0 m-auto h-7 w-7 fill-white text-white drop-shadow" />
          </>
        ) : (
          <img src={src} alt={label} className="h-full w-full object-cover" onLoad={() => setLoaded(true)} onError={onError} />
        )}
      </button>
      {viewing ? (
        <Viewer src={src} alt={label} isVideo={isVideo} onClose={close}>
          {children(close)}
        </Viewer>
      ) : null}
    </>
  );
}
