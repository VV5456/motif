"use client";

/* eslint-disable @next/next/no-img-element -- media comes from our own API */
import { Download, ImageOff, Play, X } from "lucide-react";
import { useState } from "react";
import type { AgentArtifact } from "@/lib/agent/types";
import { artifactMedia, modelName } from "@/lib/agent/view";
import type { AttachmentDTO } from "@/lib/api-types";
import { ResultButtons, Viewer, useMediaSrc, type ResultActions } from "./cards/media-card";
import { Button, buttonClass, cn } from "./ui";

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
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex shrink-0 items-center justify-between pl-1.5">
        <h2 className="text-[22px] font-medium tracking-tight">Media</h2>
        <Button size="icon" variant="ghost" aria-label="Close media" title="Close" onClick={onClose}>
          <X className="h-[22px] w-[22px]" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain">
        {loading ? (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="aspect-square animate-pulse rounded-[18px] bg-surface" />
            ))}
          </div>
        ) : results.length + uploads.length === 0 ? (
          <p className="px-1.5 text-muted-foreground">
            Pictures made in this chat will appear here, along with any photos you add.
          </p>
        ) : null}
        {results.length > 0 ? (
          <Section title={sample ? "Made in this chat (samples)" : "Made in this chat"} count={results.length}>
            {results.map((a) => {
              const model = modelName(a);
              const isVideo = artifactMedia(a) === "video";
              return (
                <Thumb
                  key={a.id}
                  id={a.id}
                  isVideo={isVideo}
                  label={model ? `Made with ${model}` : "Result"}
                  onDelete={() => actions.onDelete(a.id)}
                >
                  {(close) => (
                    <ResultButtons
                      glass
                      artifact={a}
                      actions={actions}
                      disabled={busy}
                      canDownload
                      isVideo={isVideo}
                      after={close}
                    />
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
                    <a
                      href={u.previewUrl}
                      download={u.name ?? true}
                      aria-label="Download"
                      title="Download"
                      className={buttonClass("glass", "icon")}
                    >
                      <Download className="h-[18px] w-[18px]" />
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
      <h3 className="mb-2.5 px-1.5 font-semibold">
        {title} <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
      </h3>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </section>
  );
}

/** A square picture that opens at full size. */
export function Thumb({
  id,
  isVideo,
  label,
  onDelete,
  children,
}: {
  id: string;
  isVideo: boolean;
  label: string;
  /** Offers Delete in the full-size view. */
  onDelete?: () => Promise<void>;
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
        className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[18px] bg-surface text-[15px] text-muted-foreground"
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
          "relative aspect-square cursor-zoom-in overflow-hidden rounded-[18px] bg-surface transition hover:opacity-85 focus-visible:-outline-offset-2",
          !loaded && "animate-pulse",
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
          <img
            src={src}
            alt={label}
            loading="lazy"
            className="h-full w-full object-cover"
            onLoad={() => setLoaded(true)}
            onError={onError}
          />
        )}
      </button>
      {viewing ? (
        <Viewer src={src} alt={label} isVideo={isVideo} onClose={close} onDelete={onDelete}>
          {children(close)}
        </Viewer>
      ) : null}
    </>
  );
}
