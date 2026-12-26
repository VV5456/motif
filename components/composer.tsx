"use client";

/* eslint-disable @next/next/no-img-element -- local previews and our own API */
import { ArrowUp, FileX, ImageIcon, Link2, Loader2, Plus, Square, X } from "lucide-react";
import { forwardRef, useImperativeHandle, useRef, type Dispatch, type SetStateAction } from "react";
import type { RefMode } from "@/lib/agent/types";
import type { ArtifactRefDTO, AttachmentDTO } from "@/lib/api-types";
import { ApiError, api } from "@/lib/client-api";
import type { Shape } from "@/lib/shapes";
import { ShapePicker } from "./shape-picker";
import { Button, cn } from "./ui";

export interface PendingAttachment {
  key: string;
  status: "uploading" | "ready" | "error";
  name: string;
  localPreview: string | null;
  dto?: AttachmentDTO;
  error?: string;
}

export interface Draft {
  text: string;
  attachments: PendingAttachment[];
  refs: ArtifactRefDTO[];
  refMode: RefMode;
  /** Null is Auto. */
  shape: Shape | null;
}

export const emptyDraft: Draft = { text: "", attachments: [], refs: [], refMode: "edit", shape: null };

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
    placeholder: string;
    autoFocus?: boolean;
    /** Whether pictures and links can be added to a message. */
    canAddPhotos: boolean;
    /** New pictures are samples. */
    sample: boolean;
    /** Sits on a picture. */
    glass?: boolean;
  }
>(function Composer(
  { draft, setDraft, onSend, onStop, running, stopping, sending, placeholder, autoFocus, canAddPhotos, sample, glass },
  ref,
) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const uploading = draft.attachments.some((a) => a.status === "uploading");
  const hasContent =
    draft.text.trim().length > 0 || draft.refs.length > 0 || draft.attachments.some((a) => a.status === "ready");
  // Never leave a photo out silently: a failed one has to be removed first.
  const failed = draft.attachments.some((a) => a.status === "error");
  const canSend = hasContent && !uploading && !failed && !running && !sending;

  const update = (key: string, patch: Partial<PendingAttachment>) =>
    setDraft((d) => ({
      ...d,
      attachments: d.attachments.map((a) => (a.key === key ? { ...a, ...patch } : a)),
    }));

  const addFiles = (files: File[]) => {
    if (!canAddPhotos) return;
    for (const file of files) {
      const isImage = file.type.startsWith("image/");
      const key = crypto.randomUUID();
      const item: PendingAttachment = {
        key,
        status: isImage ? "uploading" : "error",
        name: file.name,
        localPreview: isImage ? URL.createObjectURL(file) : null,
        error: isImage ? undefined : "Only pictures can be added",
      };
      setDraft((d) => ({ ...d, attachments: [...d.attachments, item] }));
      if (!isImage) continue;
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
      attachments: [...d.attachments, { key, status: "uploading", name: url, localPreview: null }],
    }));
    api
      .uploadUrl(url)
      .then((dto) => update(key, { status: "ready", dto }))
      .catch((err) => update(key, { status: "error", error: err instanceof ApiError ? err.message : "Invalid link" }));
  };

  useImperativeHandle(ref, () => ({ focus: () => textRef.current?.focus(), addFiles }));

  const remove = (key: string) => setDraft((d) => ({ ...d, attachments: d.attachments.filter((a) => a.key !== key) }));

  const edit = draft.refMode === "edit";
  return (
    <div
      className={cn(
        "relative flex flex-col gap-1 rounded-[32px] p-2 focus-within:outline-1 focus-within:outline-foreground/30",
        glass ? "bg-[rgb(28_30_32/0.78)] backdrop-blur-2xl" : "bg-surface",
      )}
    >
      {draft.attachments.length > 0 || draft.refs.length > 0 ? (
        <div className="grid max-h-44 gap-1 overflow-y-auto rounded-[22px]">
          {draft.refs.map((r) => (
            <Chip
              key={r.falArtifactId}
              label={edit ? "Editing this" : "Reference"}
              detail={edit ? "The original is kept" : "Guides the new picture"}
              icon={<ImageIcon className="h-5 w-5" />}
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
              label={a.name}
              detail={
                a.error ?? (a.status === "uploading" ? "Adding…" : a.dto?.kind === "url" ? "Your link" : "Your photo")
              }
              preview={a.localPreview ?? (a.dto?.kind !== "url" ? a.dto?.previewUrl : null) ?? null}
              icon={a.status === "error" ? <FileX className="h-5 w-5" /> : <Link2 className="h-5 w-5" />}
              uploading={a.status === "uploading"}
              error={a.status === "error"}
              onRemove={() => remove(a.key)}
            />
          ))}
        </div>
      ) : null}
      <div className="flex items-end gap-1.5">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        {canAddPhotos ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-12 w-12"
            aria-label="Add photo"
            title="Add photo"
            onClick={() => fileRef.current?.click()}
          >
            <Plus className="h-[22px] w-[22px]" />
          </Button>
        ) : null}
        <ShapePicker shape={draft.shape} onPick={(shape) => setDraft((d) => ({ ...d, shape }))} sample={sample} />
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
            if (canAddPhotos && URL_ONLY.test(text)) {
              e.preventDefault();
              addUrl(text);
            }
          }}
          aria-label="Message"
          placeholder={placeholder}
          className="field-sizing-content block max-h-48 min-h-12 min-w-0 flex-1 resize-none bg-transparent py-3 text-[17px] leading-6 outline-none placeholder:text-muted-foreground"
        />
        {running ? (
          <Button
            variant="primary"
            size="icon"
            className="h-12 w-12"
            onClick={onStop}
            loading={stopping}
            aria-label="Stop"
            title="Stop"
          >
            {!stopping ? <Square className="h-4 w-4 fill-current" /> : null}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="icon"
            className="h-12 w-12"
            onClick={onSend}
            disabled={!canSend}
            loading={sending}
            aria-label="Send"
            title={
              uploading ? "Waiting for uploads…" : failed ? "Remove the file that couldn't be added first" : "Send"
            }
          >
            {!sending ? <ArrowUp className="h-[22px] w-[22px]" /> : null}
          </Button>
        )}
      </div>
      {running && hasContent ? (
        <p role="status" className="px-4 pb-1.5 text-[15px] text-muted-foreground">
          You can send this when the current one is done.
        </p>
      ) : null}
    </div>
  );
});

function Chip({
  label,
  detail,
  preview,
  isVideo,
  icon,
  uploading,
  error,
  onRemove,
}: {
  label: string;
  detail: string;
  preview: string | null;
  isVideo?: boolean;
  icon: React.ReactNode;
  uploading?: boolean;
  error?: boolean;
  onRemove: () => void;
}) {
  const thumb = "h-14 w-14 shrink-0 rounded-[14px] object-cover";
  return (
    <div className="flex min-w-0 items-center gap-3.5 rounded-[22px] bg-foreground/[0.08] p-1.5">
      {preview ? (
        isVideo ? (
          <video src={preview} muted className={thumb} />
        ) : (
          <img src={preview} alt="" className={thumb} />
        )
      ) : (
        <span className={cn(thumb, "flex items-center justify-center bg-foreground/10")}>{icon}</span>
      )}
      <span className="min-w-0 flex-1 text-[15px] leading-snug">
        <span className="block truncate font-semibold">{label}</span>
        <span
          role={error ? "alert" : undefined}
          className={cn("block", error ? "text-danger" : "text-muted-foreground")}
        >
          {detail}
        </span>
      </span>
      {uploading ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : null}
      <Button variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={onRemove}>
        <X className="h-5 w-5" />
      </Button>
    </div>
  );
}
