"use client";

/* eslint-disable @next/next/no-img-element -- thumbnails come from our own API */
import { Check, ImageIcon, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { ConversationSummaryDTO } from "@/lib/api-types";
import { Button, cn, timeAgo } from "./ui";

export function Sidebar({
  conversations,
  activeId,
  state,
  onReload,
  onSelect,
  onNew,
  onRename,
  onDelete,
}: {
  conversations: ConversationSummaryDTO[];
  activeId: string | null;
  state: "loading" | "ready" | "error";
  onReload: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <Button variant="outline" className="w-full justify-start" onClick={onNew}>
          <Plus className="h-4 w-4" /> New chat
        </Button>
      </div>
      <h2 className="px-4 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">Your chats</h2>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {state === "loading" && conversations.length === 0 ? (
          <div className="space-y-2 p-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="shimmer h-12 rounded-lg" />
            ))}
          </div>
        ) : null}
        {state === "error" ? (
          <div className="px-2 py-3 text-sm text-muted-foreground">
            Couldn&apos;t load your chats.
            <Button size="sm" variant="outline" className="mt-2 block" onClick={onReload}>
              Try again
            </Button>
          </div>
        ) : null}
        {state === "ready" && conversations.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            Everything you make is saved here, so you can come back to it.
          </p>
        ) : null}
        {conversations.map((c) => (
          <Row
            key={c.id}
            c={c}
            active={c.id === activeId}
            onSelect={() => onSelect(c.id)}
            onRename={(t) => onRename(c.id, t)}
            onDelete={() => onDelete(c.id)}
          />
        ))}
      </nav>
    </div>
  );
}

function Row({
  c,
  active,
  onSelect,
  onRename,
  onDelete,
}: {
  c: ConversationSummaryDTO;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(c.title);
  const [confirming, setConfirming] = useState(false);

  if (editing) {
    return (
      <form
        className="flex items-center gap-1 rounded-lg bg-surface-2 p-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) onRename(title.trim());
          setEditing(false);
        }}
      >
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          onBlur={(e) => {
            if (!e.currentTarget.form?.contains(e.relatedTarget)) setEditing(false);
          }}
          aria-label="Chat name"
          maxLength={80}
          className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-sm outline-none focus:border-accent"
        />
        <Button size="icon" variant="ghost" type="submit" aria-label="Save name" className="h-8 w-8">
          <Check className="h-4 w-4" />
        </Button>
      </form>
    );
  }

  return (
    <div
      className={cn(
        "group relative rounded-lg transition",
        active ? "bg-surface-2" : "hover:bg-surface-2/60",
      )}
      onMouseLeave={() => setConfirming(false)}
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
        className="flex w-full cursor-pointer items-center gap-3 rounded-lg p-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-muted-foreground">
        {c.thumbnailUrl ? (
          c.thumbnailKind === "video" ? (
            <video src={c.thumbnailUrl} muted preload="metadata" className="h-full w-full object-cover" />
          ) : (
            <img src={c.thumbnailUrl} alt="" className="h-full w-full object-cover" />
          )
        ) : c.thumbnailKind === null ? (
          <MessageSquare className="h-4 w-4" />
        ) : (
          <ImageIcon className="h-4 w-4" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{c.title}</div>
        <div className="text-xs text-muted-foreground">{timeAgo(c.updatedAt)}</div>
      </div>
      </button>
      <div
        className={cn(
          "invisible absolute inset-y-0 right-1.5 my-auto flex h-8 items-center gap-0.5 rounded-md bg-surface-2 group-focus-within:visible group-hover:visible",
          // Touch screens have no hover: the open chat keeps its buttons.
          active && "pointer-coarse:visible",
          confirming && "visible",
        )}
      >
        {confirming ? (
          <>
            <Button size="sm" variant="danger" className="h-7 px-2 text-xs" onClick={onDelete}>
              Delete
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Keep" onClick={() => setConfirming(false)}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </>
        ) : (
          <>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Rename chat" onClick={() => {
              setTitle(c.title);
              setEditing(true);
            }}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Delete chat" onClick={() => setConfirming(true)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
