"use client";

import { ArrowDown, ImagePlus, Images, Menu, SquarePen, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AgentArtifact, AgentMode, RefMode, TurnStatus } from "@/lib/agent/types";
import { artifactFile, artifactMedia } from "@/lib/agent/view";
import {
  mediaUrl,
  type ArtifactRefDTO,
  type AttachmentDTO,
  type ConversationSummaryDTO,
  type TurnDTO,
} from "@/lib/api-types";
import { ApiError, api } from "@/lib/client-api";
import { DemoBadge, ThemeToggle } from "./chrome";
import { Composer, emptyDraft, type ComposerHandle, type Draft } from "./composer";
import { EmptyState, type Example } from "./empty-state";
import { MediaPanel } from "./media-panel";
import { Sidebar } from "./sidebar";
import { SendingTurn, TurnView } from "./turn-view";
import { Button, Mark, cn } from "./ui";

interface Payload {
  text: string;
  attachments: AttachmentDTO[];
  refs: ArtifactRefDTO[];
  refMode: RefMode;
  /** Another version of a message already sent. */
  again?: boolean;
}

/** The API takes at most this many earlier results per message. */
const MAX_REFS = 4;

function idFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/c\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function ChatApp() {
  const router = useRouter();
  const pathname = usePathname();
  const routeId = idFromPath(pathname);

  const [mode, setMode] = useState<AgentMode | null>(null);
  const [conversations, setConversations] = useState<ConversationSummaryDTO[]>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [conv, setConv] = useState<{ id: string; title: string; mode: AgentMode | null } | null>(null);
  const [turns, setTurns] = useState<TurnDTO[]>([]);
  const [convState, setConvState] = useState<"idle" | "loading" | "missing" | "error">("idle");
  // undefined = first render, so the initial URL is always loaded.
  const [prevRoute, setPrevRoute] = useState<string | null | undefined>(undefined);

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<{ message: string; retry?: Payload } | null>(null);
  // The message being sent, shown right away.
  const [outgoing, setOutgoing] = useState<(Payload & { since: number }) | null>(null);
  const [active, setActive] = useState<{ turnId: string; responseId: string | null; status: TurnStatus } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stops, setStops] = useState<Record<string, number>>({});
  const [drawer, setDrawer] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [results, setResults] = useState<Record<string, AgentArtifact[]>>({});
  const composerRef = useRef<ComposerHandle>(null);

  const refreshList = useCallback(() => {
    api
      .conversations()
      .then((list) => {
        setConversations(list);
        setListState("ready");
      })
      .catch(() => setListState("error"));
  }, []);

  useEffect(() => {
    api.config().then((c) => setMode(c.mode)).catch(() => {});
    refreshList();
  }, [refreshList]);

  // When the URL moves to a chat we don't hold, reset during render, then load it.
  // (After the first send, the URL moves to the chat we just created: nothing to reset.)
  if (routeId !== prevRoute) {
    setPrevRoute(routeId);
    if (routeId === null || routeId !== conv?.id) {
      setActive(null);
      setStopping(false);
      setSendError(null);
      setOutgoing(null);
      setDrawer(false);
      // Picked results belong to the chat we're leaving.
      setDraft((d) => (d.refs.length ? { ...d, refs: [] } : d));
      setConv(null);
      setTurns([]);
      setResults({});
      setConvState(routeId ? "loading" : "idle");
    }
  }
  useEffect(() => {
    if (!routeId || convState !== "loading") return;
    let cancelled = false;
    api
      .conversation(routeId)
      .then((dto) => {
        if (cancelled) return;
        setConv({ id: dto.conversation.id, title: dto.conversation.title, mode: dto.conversation.mode });
        setTurns(dto.turns);
        setConvState("idle");
      })
      .catch((err) => {
        if (!cancelled) setConvState(err instanceof ApiError && err.status === 404 ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [routeId, convState]);

  // Which chat is on screen, so a slow send can't add its message to another one.
  const routeRef = useRef(routeId);
  useEffect(() => {
    routeRef.current = routeId;
  }, [routeId]);

  const running = active?.status === "running" || active?.status === "waiting";

  const onStatus = useCallback(
    (turnId: string, status: TurnStatus, responseId: string | null) => {
      setActive((cur) => {
        if (status === "running" || status === "waiting") return { turnId, responseId, status };
        if (cur?.turnId === turnId) return null;
        return cur;
      });
      if (status !== "running" && status !== "waiting") {
        setStopping(false);
        refreshList();
      }
    },
    [refreshList],
  );

  const onResults = useCallback((turnId: string, found: AgentArtifact[]) => {
    setResults((r) => ({ ...r, [turnId]: found }));
  }, []);
  // Newest first. A photo sent again by Retry or Regenerate is listed once.
  const made = turns.flatMap((t) => results[t.id] ?? []).reverse();
  const uploads = [
    ...new Map(
      turns
        .flatMap((t) => t.attachments)
        .filter((a) => a.kind !== "url" || a.mimeType?.startsWith("image"))
        .map((a) => [a.id, a]),
    ).values(),
  ].reverse();

  const send = async (payload: Payload, sentDraft?: Draft) => {
    const from = routeRef.current;
    const stillHere = () => routeRef.current === from;
    setSending(true);
    setSendError(null);
    setOutgoing({ ...payload, since: Date.now() });
    if (sentDraft) setDraft(emptyDraft);
    const addTurn = (
      saved: { conversationId: string; turnId: string },
      rest: Pick<TurnDTO, "status" | "responseId" | "snapshot" | "errorMessage">,
    ) => {
      refreshList();
      if (!stillHere()) return;
      if (!conv) {
        // First message of a new chat: adopt the id and update the URL without remounting.
        setConv({ id: saved.conversationId, title: payload.text || "Image edit", mode });
        window.history.replaceState(null, "", `/c/${saved.conversationId}`);
      }
      setTurns((t) => [
        ...t,
        {
          id: saved.turnId,
          text: payload.text,
          attachments: payload.attachments,
          artifactRefs: payload.refs,
          refMode: payload.refMode,
          costUsd: null,
          createdAt: Date.now(),
          ...rest,
        },
      ]);
    };
    try {
      const res = await api.chat({
        conversationId: conv?.id,
        text: payload.text,
        attachmentIds: payload.attachments.map((a) => a.id),
        artifactRefs: payload.refs.map((r) => r.falArtifactId),
        refMode: payload.refMode,
        again: payload.again,
      });
      const here = stillHere();
      addTurn(res, { status: "running", responseId: res.responseId, snapshot: res.snapshot, errorMessage: null });
      if (here) setActive({ turnId: res.turnId, responseId: res.responseId, status: "running" });
    } catch (err) {
      // The agent refused it, but the message is saved: show it in the thread with Retry.
      if (err instanceof ApiError && err.saved) {
        addTurn(err.saved, { status: "failed", responseId: null, snapshot: null, errorMessage: err.message });
        return;
      }
      const message = err instanceof ApiError ? err.message : "Couldn't reach the agent.";
      if (!sentDraft) {
        if (stillHere()) setSendError({ message, retry: payload });
        return;
      }
      // Put the message back in the box, unless something new was typed meanwhile.
      const back = stillHere() ? sentDraft : { ...sentDraft, refs: [] };
      setDraft((d) => (d.text || d.attachments.length || d.refs.length ? d : back));
      setSendError({ message });
    } finally {
      setSending(false);
      if (stillHere()) setOutgoing(null);
    }
  };

  const sendDraft = () => {
    const ready = draft.attachments.filter((a) => a.status === "ready" && a.dto).map((a) => a.dto!);
    void send({ text: draft.text.trim(), attachments: ready, refs: draft.refs, refMode: draft.refMode }, draft);
  };

  const stop = async () => {
    if (!active?.responseId) return;
    setStopping(true);
    try {
      await api.cancel(active.responseId);
      // The stream is closed while a question is open, so read the run again to see it stop.
      const { turnId } = active;
      setStops((s) => ({ ...s, [turnId]: (s[turnId] ?? 0) + 1 }));
    } catch (err) {
      setStopping(false);
      setSendError({ message: err instanceof ApiError ? err.message : "Couldn't stop it. Try again." });
    }
  };

  const resend = (turn: TurnDTO, again: boolean) =>
    void send({
      text: turn.text,
      attachments: turn.attachments,
      refs: turn.artifactRefs,
      refMode: turn.refMode,
      again,
    });

  const refFor = (artifact: AgentArtifact): ArtifactRefDTO => ({
    falArtifactId: artifact.id,
    mediaType: artifactMedia(artifact) ?? "image",
    previewUrl: artifactFile(artifact) ? mediaUrl(artifact.id) : "",
  });

  const actions = {
    onEdit: (artifact: AgentArtifact) => {
      setDraft((d) => ({ ...d, refs: [refFor(artifact)], refMode: "edit" }));
      composerRef.current?.focus();
    },
    onReference: (artifact: AgentArtifact) => {
      setDraft((d) => {
        // Picking a reference after "Edit this" starts over: the two mean different things.
        const kept = d.refMode === "reference" ? d.refs.filter((r) => r.falArtifactId !== artifact.id) : [];
        return { ...d, refs: [...kept, refFor(artifact)].slice(-MAX_REFS), refMode: "reference" };
      });
      composerRef.current?.focus();
    },
  };

  // Where the panel covers the chat, it closes so the message box is in view.
  const closeMediaIfCovering = () => {
    if (!window.matchMedia("(min-width: 80rem)").matches) setMediaOpen(false);
  };
  const panelActions = {
    onEdit: (a: AgentArtifact) => {
      closeMediaIfCovering();
      actions.onEdit(a);
    },
    onReference: (a: AgentArtifact) => {
      closeMediaIfCovering();
      actions.onReference(a);
    },
  };

  const runExample = async (example: Example) => {
    const payload: Payload = { text: example.prompt, attachments: [], refs: [], refMode: "edit" };
    if (!example.attach) {
      void send(payload);
      return;
    }
    const from = routeRef.current;
    setSending(true);
    setOutgoing({
      ...payload,
      attachments: [{ id: "sample", kind: "image", previewUrl: example.attach, mimeType: "image/jpeg", name: null }],
      since: Date.now(),
    });
    try {
      const blob = await (await fetch(example.attach)).blob();
      const file = new File([blob], "sample-photo.jpg", { type: "image/jpeg" });
      const dto = await api.uploadFile(file);
      if (routeRef.current !== from) {
        setSending(false);
        return;
      }
      await send({ ...payload, attachments: [dto] });
    } catch (err) {
      setSending(false);
      setOutgoing(null);
      setSendError({ message: err instanceof ApiError ? err.message : "Couldn't load the sample photo. Try again." });
    }
  };

  // ---- stick to the bottom while new content streams in --------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastScroll = useRef({ top: 0, height: 0 });
  const [scrolledUp, setScrolledUp] = useState(false);
  const showEmpty = !routeId && turns.length === 0 && !outgoing;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [conv?.id, convState, showEmpty]);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    }
  }, [turns.length, conv?.id, outgoing]);

  // ---- drop photos anywhere; a miss would otherwise open the file and leave the app ----
  const [dropping, setDropping] = useState(false);
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  const newChat = () => {
    setDrawer(false);
    setDraft(emptyDraft);
    router.push("/");
    composerRef.current?.focus();
  };

  // A chat belongs to the engine that made it; the other one can show it but not continue it.
  const otherMode = !!(conv?.mode && mode && conv.mode !== mode);
  const busy = running || sending || otherMode;
  const editing = draft.refs.length > 0;

  const composer = otherMode ? (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
      <span className="flex-1 text-muted-foreground">
        {conv?.mode === "mock"
          ? "This chat was made in demo mode. Start a new chat to use the real agent."
          : "This chat was made with the real agent. Start a new chat to use demo mode."}
      </span>
      <Button variant="primary" size="sm" onClick={newChat}>
        New chat
      </Button>
    </div>
  ) : (
    <>
      {sendError ? (
        <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft/50 px-3 py-2 text-sm">
          <span className="flex-1">{sendError.message}</span>
          {sendError.retry ? (
            <Button size="sm" variant="outline" onClick={() => send(sendError.retry!)} disabled={busy}>
              Retry
            </Button>
          ) : null}
          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Dismiss" onClick={() => setSendError(null)}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : null}
      <Composer
        ref={composerRef}
        draft={draft}
        setDraft={setDraft}
        onSend={sendDraft}
        onStop={stop}
        running={running}
        stopping={stopping}
        sending={sending}
        autoFocus
        placeholder={
          editing
            ? draft.refMode === "edit"
              ? "Describe the change, for example: make the background a sunny beach"
              : "Describe the new image, for example: the same mug on a picnic table"
            : running
              ? active?.status === "waiting"
                ? "Answer the card above to continue…"
                : "You can write your next message"
              : turns.length > 0
                ? "Ask for a change or a new image"
                : undefined
        }
      />
    </>
  );

  return (
    <div
      className="flex h-dvh"
      onKeyDown={(e) => {
        // Escape in the full-size view only closes that view.
        if (e.key !== "Escape" || (e.target as Element).closest("dialog")) return;
        setDrawer(false);
        closeMediaIfCovering();
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDropping(!otherMode);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDropping(false);
        composerRef.current?.addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {dropping ? (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85">
          <p className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-6 py-4 font-medium">
            <ImagePlus className="h-5 w-5 text-accent" /> Drop your photo to use it
          </p>
        </div>
      ) : null}
      {/* Sidebar: fixed column on desktop, drawer on small screens */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-72 border-r border-border bg-background transition-[translate,visibility] duration-200 md:visible md:static md:translate-x-0",
          drawer ? "visible translate-x-0" : "invisible -translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between px-4">
          <button className="flex cursor-pointer items-center gap-2.5 text-lg font-semibold tracking-tight" onClick={newChat}>
            <Mark className="h-5 w-5" />
            Motif
          </button>
          <Button size="icon" variant="ghost" className="md:hidden" aria-label="Close menu" onClick={() => setDrawer(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="h-[calc(100%-3.5rem)]">
          <Sidebar
            conversations={conversations}
            activeId={conv?.id ?? null}
            state={listState}
            onReload={refreshList}
            onSelect={(id) => {
              setDrawer(false);
              router.push(`/c/${id}`);
            }}
            onNew={newChat}
            onRename={async (id, title) => {
              try {
                await api.rename(id, title);
                setConv((c) => (c?.id === id ? { ...c, title } : c));
                refreshList();
              } catch {
                setSendError({ message: "Couldn't rename that chat. Try again." });
              }
            }}
            onDelete={async (id) => {
              try {
                await api.remove(id);
                if (conv?.id === id) router.push("/");
                refreshList();
              } catch (err) {
                setSendError({
                  message: err instanceof ApiError ? err.message : "Couldn't delete that chat.",
                });
              }
            }}
          />
        </div>
      </aside>
      {drawer ? <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setDrawer(false)} /> : null}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 px-3 sm:px-4">
          <Button size="icon" variant="ghost" className="md:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Menu className="h-4 w-4" />
          </Button>
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{conv?.title ?? ""}</h2>
          {!showEmpty ? (
            <Button size="icon" variant="ghost" className="md:hidden" aria-label="Start a new chat" onClick={newChat}>
              <SquarePen className="h-4 w-4" />
            </Button>
          ) : null}
          {!showEmpty && convState !== "missing" && convState !== "error" ? (
            <Button
              size="sm"
              variant="ghost"
              className={cn("px-2.5", mediaOpen && "bg-surface-2 text-foreground")}
              aria-label={mediaOpen ? "Hide media" : "Show media"}
              aria-expanded={mediaOpen}
              title="Media in this chat"
              onClick={() => setMediaOpen(!mediaOpen)}
            >
              <Images className="h-4 w-4" />
              <span className="hidden sm:inline">Media</span>
              {made.length + uploads.length > 0 ? (
                <span className="text-xs tabular-nums">{made.length + uploads.length}</span>
              ) : null}
            </Button>
          ) : null}
          {mode === "mock" ? <DemoBadge /> : null}
          <ThemeToggle />
        </header>

        {showEmpty ? (
          <div className="flex flex-1 flex-col overflow-y-auto">
            <EmptyState onExample={runExample} disabled={busy}>
              {composer}
            </EmptyState>
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto overscroll-contain"
              onScroll={(e) => {
                const el = e.currentTarget;
                const last = lastScroll.current;
                lastScroll.current = { top: el.scrollTop, height: el.scrollHeight };
                const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                // Content changing height also moves the scroll position. Only the user scrolling
                // up, with the height unchanged, stops the chat from following new results.
                if (near) atBottom.current = true;
                else if (el.scrollHeight === last.height && el.scrollTop < last.top) atBottom.current = false;
                setScrolledUp(!atBottom.current);
              }}
            >
              <div ref={contentRef} className="mx-auto w-full max-w-3xl space-y-10 px-4 py-6">
                {convState === "loading" ? (
                  <div className="space-y-4">
                    <div className="shimmer ml-auto h-10 w-2/3 rounded-2xl" />
                    <div className="shimmer aspect-[4/3] w-full max-w-xl rounded-2xl" />
                  </div>
                ) : null}
                {convState === "missing" ? (
                  <div className="py-20 text-center">
                    <p className="text-muted-foreground">This chat doesn&apos;t exist anymore.</p>
                    <Button variant="primary" className="mt-4" onClick={newChat}>
                      Start a new chat
                    </Button>
                  </div>
                ) : null}
                {convState === "error" ? (
                  <div className="py-20 text-center">
                    <p className="text-muted-foreground">Couldn&apos;t load this chat. Check that the app is still running.</p>
                    <Button variant="outline" className="mt-4" onClick={() => setConvState("loading")}>
                      Try again
                    </Button>
                  </div>
                ) : null}
                {convState === "idle"
                  ? turns.map((t) => (
                      <TurnView
                        key={t.id}
                        turn={t}
                        demo={(conv?.mode ?? mode) === "mock"}
                        actions={actions}
                        busy={busy}
                        refresh={stops[t.id] ?? 0}
                        onStatus={onStatus}
                        onResults={onResults}
                        onRetry={(turn) => resend(turn, false)}
                        onRegenerate={(turn) => resend(turn, true)}
                      />
                    ))
                  : null}
                {outgoing ? (
                  <SendingTurn
                    turn={{
                      text: outgoing.text,
                      attachments: outgoing.attachments,
                      artifactRefs: outgoing.refs,
                      refMode: outgoing.refMode,
                      since: outgoing.since,
                    }}
                  />
                ) : null}
              </div>
            </div>
            {convState === "idle" || convState === "loading" ? (
              <div className="relative mx-auto w-full max-w-3xl px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {scrolledUp ? (
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Scroll to the latest"
                    className="absolute -top-10 left-1/2 -translate-x-1/2 rounded-full bg-surface"
                    onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                ) : null}
                {composer}
              </div>
            ) : null}
          </>
        )}
      </main>

      {/* A column on wide screens; over the chat on smaller ones. */}
      {mediaOpen && !showEmpty && convState !== "missing" && convState !== "error" ? (
        <>
          <div className="fixed inset-0 z-30 bg-black/40 xl:hidden" onClick={() => setMediaOpen(false)} />
          <aside
            aria-label="Media in this chat"
            className="fixed inset-y-0 right-0 z-40 w-80 max-w-[88vw] border-l border-border bg-background xl:static xl:shrink-0"
          >
            <MediaPanel
              results={made}
              uploads={uploads}
              loading={convState === "loading"}
              sample={(conv?.mode ?? mode) === "mock"}
              busy={busy}
              actions={panelActions}
              onClose={() => setMediaOpen(false)}
            />
          </aside>
        </>
      ) : null}
    </div>
  );
}
