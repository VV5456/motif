"use client";

/* eslint-disable @next/next/no-img-element -- thumbnails come from our own API */
import { Check, ImageIcon, Images, LogOut, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { ConversationSummaryDTO } from "@/lib/api-types";
import { Button, buttonClass, cn, timeAgo } from "./ui";

export function Sidebar({
  conversations,
  activeId,
  state,
  username,
  onReload,
  onSelect,
  onNew,
  onImages,
  imagesOpen,
  onClose,
  onRename,
  onDelete,
  onSignOut,
}: {
  conversations: ConversationSummaryDTO[];
  activeId: string | null;
  state: "loading" | "ready" | "error";
  /** Null when not signed in. */
  username: string | null;
  onReload: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  /** Called when "My images" is followed. */
  onImages: () => void;
  imagesOpen: boolean;
  onClose: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onSignOut: () => void;
}) {
  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex shrink-0 items-center justify-between pl-2.5">
        <h2 className="text-[22px] font-medium tracking-tight">Your chats</h2>
        <div className="flex">
          <Button size="icon" variant="ghost" aria-label="New chat" title="New chat" onClick={onNew}>
            <Plus className="h-[22px] w-[22px]" />
          </Button>
          <Button size="icon" variant="ghost" data-close aria-label="Close your chats" title="Close" onClick={onClose}>
            <X className="h-[22px] w-[22px]" />
          </Button>
        </div>
      </div>
      <Link
        href="/images"
        aria-current={imagesOpen ? "page" : undefined}
        onClick={onImages}
        className={cn(
          "flex shrink-0 items-center gap-3.5 rounded-[22px] p-2 font-semibold transition",
          imagesOpen ? "bg-surface-2" : "hover:bg-surface",
        )}
      >
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[15px] bg-surface text-muted-foreground">
          <Images className="h-[22px] w-[22px]" />
        </span>
        My images
      </Link>
      <nav aria-label="Your chats" className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain">
        {state === "loading" && conversations.length === 0
          ? [0, 1, 2].map((i) => <div key={i} className="h-[72px] animate-pulse rounded-[22px] bg-surface" />)
          : null}
        {state === "error" ? (
          <div className="space-y-3 px-2.5 text-muted-foreground">
            <p>Couldn&apos;t load your chats.</p>
            <Button onClick={onReload}>Try again</Button>
          </div>
        ) : null}
        {state === "ready" && conversations.length === 0 ? (
          <p className="px-2.5 text-muted-foreground">
            {username !== null
              ? "Everything you make is saved here, so you can come back to it."
              : "What you make shows up here. Sign in to keep it."}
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
      {username !== null ? (
        <div className="flex shrink-0 items-center justify-between gap-3 pl-2.5">
          <span className="min-w-0 truncate text-[15px] text-muted-foreground">Signed in as {username}</span>
          <Button onClick={onSignOut}>
            <LogOut className="h-[18px] w-[18px]" /> Sign out
          </Button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between gap-3 pl-2.5">
          <span className="min-w-0 text-[15px] text-muted-foreground">You&apos;re not signed in</span>
          <Link href="/login" className={buttonClass("primary")}>
            Sign in
          </Link>
        </div>
      )}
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

  const thumb = (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[15px] bg-surface text-muted-foreground">
      {c.thumbnailUrl ? (
        c.thumbnailKind === "video" ? (
          <video src={c.thumbnailUrl} muted preload="metadata" className="h-full w-full object-cover" />
        ) : (
          <img src={c.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        )
      ) : c.thumbnailKind === null ? (
        <MessageSquare className="h-5 w-5" />
      ) : (
        <ImageIcon className="h-5 w-5" />
      )}
    </span>
  );
  const row = "flex items-center gap-3.5 rounded-[22px] bg-surface-2 p-2";

  if (editing) {
    return (
      <form
        className={cn(row, "gap-1.5")}
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) onRename(title.trim());
          setEditing(false);
        }}
      >
        {thumb}
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // Leave the chat list open: Escape only gives up the new name.
            e.stopPropagation();
            setEditing(false);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.form?.contains(e.relatedTarget)) setEditing(false);
          }}
          aria-label="Chat name"
          maxLength={80}
          className="ml-2 h-11 min-w-0 flex-1 rounded-[14px] bg-border px-3.5 font-semibold"
        />
        <Button size="icon" variant="ghost" type="submit" aria-label="Save name" title="Save">
          <Check className="h-5 w-5" />
        </Button>
      </form>
    );
  }

  if (confirming) {
    return (
      <div role="group" aria-label={`Delete ${c.title}?`} className="rounded-[22px] bg-surface-2 p-2">
        <div className="flex items-center gap-3.5">
          {thumb}
          <span className="min-w-0 flex-1 font-semibold">Delete this chat and its pictures?</span>
        </div>
        <p className="px-1.5 pt-2 text-[15px] leading-snug text-muted-foreground">
          Photos you added to it go too. You can&apos;t undo this, so download anything you want to keep first.
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <Button autoFocus variant="primary" onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <Button className="bg-border hover:bg-border/70" onClick={onDelete}>
            Delete
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "group flex items-center rounded-[22px] pr-1 transition",
        active ? "bg-surface-2" : "hover:bg-surface",
      )}
    >
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-[22px] p-2 text-left focus-visible:-outline-offset-2"
      >
        {thumb}
        <span className="min-w-0">
          <span className="block truncate font-semibold">{c.title}</span>
          <span className="block text-[15px] text-muted-foreground">{timeAgo(c.updatedAt)}</span>
        </span>
      </button>
      {/* Touch screens have no hover, so there only the open chat has its buttons. */}
      <div
        className={cn(
          "flex shrink-0",
          !active && "sr-only group-focus-within:not-sr-only group-hover:not-sr-only pointer-coarse:hidden",
        )}
      >
        <Button
          size="icon"
          variant="ghost"
          aria-label="Rename chat"
          title="Rename"
          onClick={() => {
            setTitle(c.title);
            setEditing(true);
          }}
        >
          <Pencil className="h-[18px] w-[18px]" />
        </Button>
        <Button size="icon" variant="ghost" aria-label="Delete chat" title="Delete" onClick={() => setConfirming(true)}>
          <Trash2 className="h-[18px] w-[18px]" />
        </Button>
      </div>
    </div>
  );
}
