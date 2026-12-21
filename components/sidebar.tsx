"use client";

/* eslint-disable @next/next/no-img-element -- thumbnails come from our own API */
import { Check, ImageIcon, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { ConversationSummaryDTO } from "@/lib/api-types";
import { Button, cn, timeAgo } from "./ui";

export function Sidebar({
  conversations,
  activeId,
  loading,
  onSelect,
  onNew,
  onRename,
  onDelete,
}: {
  conversations: ConversationSummaryDTO[];
  activeId: string | null;
  loading: boolean;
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
      <div className="px-4 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Your chats
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {loading && conversations.length === 0 ? (
          <div className="space-y-2 p-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="shimmer h-12 rounded-lg" />
            ))}
          </div>
        ) : null}
        {!loading && conversations.length === 0 ? (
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
        "group relative flex cursor-pointer items-center gap-3 rounded-lg p-1.5 transition",
        active ? "bg-surface-2" : "hover:bg-surface-2/60",
      )}
      onClick={onSelect}
      onMouseLeave={() => setConfirming(false)}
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
      <div
        className={cn(
          "absolute right-1.5 flex items-center gap-0.5 rounded-md bg-surface-2 opacity-0 transition group-hover:opacity-100",
          confirming && "opacity-100",
        )}
        onClick={(e) => e.stopPropagation()}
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
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Rename chat" onClick={() => setEditing(true)}>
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
