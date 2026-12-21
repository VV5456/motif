"use client";

/* eslint-disable @next/next/no-img-element -- local previews and our own API */
import { ArrowUp, Clapperboard, Link2, Loader2, Paperclip, Square, X } from "lucide-react";
import { forwardRef, useImperativeHandle, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { ArtifactRefDTO, AttachmentDTO } from "@/lib/api-types";
import { ApiError, api } from "@/lib/client-api";
import { Button, cn } from "./ui";

export interface PendingAttachment {
  key: string;
  status: "uploading" | "ready" | "error";
  name: string;
  localPreview: string | null;
  isVideo: boolean;
  dto?: AttachmentDTO;
  error?: string;
}

export interface Draft {
  text: string;
  attachments: PendingAttachment[];
  refs: ArtifactRefDTO[];
}

export const emptyDraft: Draft = { text: "", attachments: [], refs: [] };

export interface ComposerHandle {
  focus: () => void;
  addFiles: (files: File[]) => void;
}

const URL_ONLY = /^https?:\/\/\S+$/i;

/**
 * Draft text, attachment chips and result references. One primary action per state:
 * Send while idle, Stop while this chat is running. Uploads start as soon as a file is
 * added, so sending isn't delayed.
 */
export const Composer = forwardRef<
  ComposerHandle,
  {
    draft: Draft;
    setDraft: Dispatch<SetStateAction<Draft>>;
    onSend: () => void;
    onStop: () => void;
    running: boolean;
    stopping: boolean;
    sending: boolean;
    placeholder?: string;
    autoFocus?: boolean;
  }
>(function Composer(
  { draft, setDraft, onSend, onStop, running, stopping, sending, placeholder, autoFocus },
  ref,
) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const uploading = draft.attachments.some((a) => a.status === "uploading");
  const hasContent =
    draft.text.trim().length > 0 ||
    draft.refs.length > 0 ||
    draft.attachments.some((a) => a.status === "ready");
  const canSend = hasContent && !uploading && !running && !sending;

  const update = (key: string, patch: Partial<PendingAttachment>) =>
    setDraft((d) => ({
      ...d,
      attachments: d.attachments.map((a) => (a.key === key ? { ...a, ...patch } : a)),
    }));

  const addFiles = (files: File[]) => {
    for (const file of files) {
      const isMedia = file.type.startsWith("image/") || file.type.startsWith("video/");
      const key = crypto.randomUUID();
      const item: PendingAttachment = {
        key,
        status: isMedia ? "uploading" : "error",
        name: file.name,
        localPreview: isMedia ? URL.createObjectURL(file) : null,
        isVideo: file.type.startsWith("video/"),
        error: isMedia ? undefined : "Only images and videos",
      };
      setDraft((d) => ({ ...d, attachments: [...d.attachments, item] }));
      if (!isMedia) continue;
      api
        .uploadFile(file)
        .then((dto) => update(key, { status: "ready", dto }))
        .catch((err) =>
          update(key, { status: "error", error: err instanceof ApiError ? err.message : "Upload failed" }),
        );
    }
  };

  const addUrl = (url: string) => {
    const key = crypto.randomUUID();
    setDraft((d) => ({
      ...d,
      attachments: [
        ...d.attachments,
        { key, status: "uploading", name: url, localPreview: null, isVideo: false },
      ],
    }));
    api
      .uploadUrl(url)
      .then((dto) => update(key, { status: "ready", dto }))
      .catch((err) => update(key, { status: "error", error: err instanceof ApiError ? err.message : "Invalid link" }));
  };

  useImperativeHandle(ref, () => ({ focus: () => textRef.current?.focus(), addFiles }));

  const remove = (key: string) =>
    setDraft((d) => ({ ...d, attachments: d.attachments.filter((a) => a.key !== key) }));

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        addFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        "rounded-2xl border bg-surface shadow-sm transition",
        dragOver ? "border-accent ring-2 ring-ring" : "border-border focus-within:border-accent/60",
      )}
    >
      {draft.attachments.length > 0 || draft.refs.length > 0 ? (
        <div className="flex flex-wrap gap-2 px-3 pt-3">
          {draft.refs.map((r) => (
            <Chip
              key={r.falArtifactId}
              label="Earlier result"
              icon={<Clapperboard className="h-3.5 w-3.5" />}
              preview={r.previewUrl}
              isVideo={r.mediaType === "video"}
              onRemove={() =>
                setDraft((d) => ({ ...d, refs: d.refs.filter((x) => x.falArtifactId !== r.falArtifactId) }))
              }
            />
          ))}
          {draft.attachments.map((a) => (
            <Chip
              key={a.key}
              label={a.error ?? a.name}
              preview={a.localPreview ?? (a.dto?.kind !== "url" ? a.dto?.previewUrl : null) ?? null}
              isVideo={a.isVideo}
              icon={a.dto?.kind === "url" || (!a.localPreview && !a.dto) ? <Link2 className="h-3.5 w-3.5" /> : null}
              uploading={a.status === "uploading"}
              error={a.status === "error"}
              onRemove={() => remove(a.key)}
            />
          ))}
        </div>
      ) : null}
      <textarea
        ref={textRef}
        autoFocus={autoFocus}
        value={draft.text}
        rows={1}
        onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) onSend();
          }
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files);
          if (files.length) {
            e.preventDefault();
            addFiles(files);
            return;
          }
          const text = e.clipboardData.getData("text").trim();
          if (URL_ONLY.test(text)) {
            e.preventDefault();
            addUrl(text);
          }
        }}
        placeholder={placeholder ?? "Describe an image or video… (paste a photo or link to use it)"}
        className="field-sizing-content block max-h-48 min-h-[52px] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
        <div className="flex items-center gap-1">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()} title="Attach a photo or video">
            <Paperclip className="h-4 w-4" />
            <span className="hidden sm:inline">Attach</span>
          </Button>
        </div>
        {running ? (
          <Button variant="outline" size="sm" onClick={onStop} loading={stopping} aria-label="Stop">
            {!stopping ? <Square className="h-3.5 w-3.5 fill-current" /> : null}
            Stop
          </Button>
        ) : (
          <Button
            variant="primary"
            size="icon"
            onClick={onSend}
            disabled={!canSend}
            loading={sending}
            aria-label="Send"
            title={uploading ? "Waiting for uploads…" : "Send"}
          >
            {!sending ? <ArrowUp className="h-4 w-4" /> : null}
          </Button>
        )}
      </div>
    </div>
  );
});

function Chip({
  label,
  preview,
  isVideo,
  icon,
  uploading,
  error,
  onRemove,
}: {
  label: string;
  preview: string | null;
  isVideo?: boolean;
  icon?: React.ReactNode;
  uploading?: boolean;
  error?: boolean;
  onRemove: () => void;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-64 items-center gap-2 rounded-lg border py-1 pr-1 pl-1 text-xs",
        error ? "border-danger/50 bg-danger-soft/50 text-danger" : "border-border bg-surface-2",
      )}
    >
      {preview ? (
        isVideo ? (
          <video src={preview} muted className="h-8 w-8 rounded object-cover" />
        ) : (
          <img src={preview} alt="" className="h-8 w-8 rounded object-cover" />
        )
      ) : (
        <span className="flex h-8 w-6 items-center justify-center">{icon}</span>
      )}
      <span className="truncate">{label}</span>
      {uploading ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : null}
      <button
        type="button"
        onClick={onRemove}
        className="rounded p-1 text-muted-foreground hover:bg-border/60 hover:text-foreground cursor-pointer"
        aria-label={`Remove ${label}`}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
