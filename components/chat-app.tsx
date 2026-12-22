"use client";

import { Menu, X } from "lucide-react";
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
import { Sidebar } from "./sidebar";
import { TurnView } from "./turn-view";
import { Button, cn } from "./ui";

interface Payload {
  text: string;
  attachments: AttachmentDTO[];
  refs: ArtifactRefDTO[];
  refMode: RefMode;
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
  const [listLoading, setListLoading] = useState(true);
  const [conv, setConv] = useState<{ id: string; title: string; mode: AgentMode | null } | null>(null);
  const [turns, setTurns] = useState<TurnDTO[]>([]);
  const [convState, setConvState] = useState<"idle" | "loading" | "missing">("idle");
  // undefined = first render, so the initial URL is always loaded.
  const [prevRoute, setPrevRoute] = useState<string | null | undefined>(undefined);

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<{ message: string; payload: Payload } | null>(null);
  const [active, setActive] = useState<{ turnId: string; responseId: string | null; status: TurnStatus } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stops, setStops] = useState<Record<string, number>>({});
  const [drawer, setDrawer] = useState(false);
  const composerRef = useRef<ComposerHandle>(null);

  const refreshList = useCallback(() => {
    api
      .conversations()
      .then(setConversations)
      .catch(() => {})
      .finally(() => setListLoading(false));
  }, []);

  useEffect(() => {
    api.config().then((c) => setMode(c.mode)).catch(() => setMode("mock"));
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
      setDrawer(false);
      // Picked results belong to the chat we're leaving.
      setDraft((d) => (d.refs.length ? { ...d, refs: [] } : d));
      setConv(null);
      setTurns([]);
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
      .catch(() => {
        if (!cancelled) setConvState("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [routeId, convState]);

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

  const send = async (payload: Payload, fromDraft: boolean) => {
    setSending(true);
    setSendError(null);
    const addTurn = (
      saved: { conversationId: string; turnId: string },
      rest: Pick<TurnDTO, "status" | "responseId" | "snapshot" | "errorMessage">,
    ) => {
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
      if (fromDraft) setDraft(emptyDraft);
      refreshList();
    };
    try {
      const res = await api.chat({
        conversationId: conv?.id,
        text: payload.text,
        attachmentIds: payload.attachments.map((a) => a.id),
        artifactRefs: payload.refs.map((r) => r.falArtifactId),
        refMode: payload.refMode,
      });
      addTurn(res, { status: "running", responseId: res.responseId, snapshot: res.snapshot, errorMessage: null });
      setActive({ turnId: res.turnId, responseId: res.responseId, status: "running" });
    } catch (err) {
      // The agent refused it, but the message is saved: show it in the thread with Retry.
      if (err instanceof ApiError && err.saved) {
        addTurn(err.saved, { status: "failed", responseId: null, snapshot: null, errorMessage: err.message });
        return;
      }
      setSendError({
        message: err instanceof ApiError ? err.message : "Couldn't reach the agent. Retry?",
        payload,
      });
    } finally {
      setSending(false);
    }
  };

  const sendDraft = () => {
    const ready = draft.attachments.filter((a) => a.status === "ready" && a.dto).map((a) => a.dto!);
    void send({ text: draft.text.trim(), attachments: ready, refs: draft.refs, refMode: draft.refMode }, true);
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
      setSendError({ message: err instanceof ApiError ? err.message : "Couldn't stop it. Try again.", payload: { text: "", attachments: [], refs: [], refMode: "edit" } });
    }
  };

  const retry = (turn: TurnDTO) =>
    void send(
      { text: turn.text, attachments: turn.attachments, refs: turn.artifactRefs, refMode: turn.refMode },
      false,
    );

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

  const runExample = async (example: Example) => {
    if (!example.attachSample) {
      void send({ text: example.prompt, attachments: [], refs: [], refMode: "edit" }, false);
      return;
    }
    setSending(true);
    try {
      const blob = await (await fetch("/mock/sample-input.jpg")).blob();
      const file = new File([blob], "sample-photo.jpg", { type: "image/jpeg" });
      const dto = await api.uploadFile(file);
      await send({ text: example.prompt, attachments: [dto], refs: [], refMode: "edit" }, false);
    } catch (err) {
      setSending(false);
      setSendError({
        message: err instanceof ApiError ? err.message : "Couldn't load the sample photo.",
        payload: { text: example.prompt, attachments: [], refs: [], refMode: "edit" },
      });
    }
  };

  // ---- stick to the bottom while new content streams in --------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [conv?.id, convState]);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    }
  }, [turns.length, conv?.id]);

  // A chat belongs to the engine that made it; the other one can show it but not continue it.
  const otherMode = !!(conv?.mode && mode && conv.mode !== mode);
  const busy = running || sending || otherMode;
  const showEmpty = !routeId && turns.length === 0;
  const editing = draft.refs.length > 0;

  const composer = otherMode ? (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
      <span className="flex-1 text-muted-foreground">
        {conv?.mode === "mock"
          ? "This chat was made in demo mode. Start a new chat to use the real agent."
          : "This chat was made with the real agent. Start a new chat to use demo mode."}
      </span>
      <Button variant="primary" size="sm" onClick={() => router.push("/")}>
        New chat
      </Button>
    </div>
  ) : (
    <>
      {sendError ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm">
          <span className="flex-1">{sendError.message}</span>
          {sendError.payload.text || sendError.payload.attachments.length || sendError.payload.refs.length ? (
            <Button size="sm" variant="outline" onClick={() => send(sendError.payload, false)} disabled={busy}>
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
                : "The agent is working… press Stop to cancel"
              : undefined
        }
      />
    </>
  );

  return (
    <div className="flex h-full">
      {/* Sidebar: fixed column on desktop, drawer on small screens */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-72 border-r border-border bg-background transition-transform md:static md:translate-x-0",
          drawer ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between px-4">
          <button className="flex items-center gap-2 font-semibold cursor-pointer" onClick={() => router.push("/")}>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-sm text-accent-foreground">
              M
            </span>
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
            loading={listLoading}
            onSelect={(id) => router.push(`/c/${id}`)}
            onNew={() => {
              setDraft(emptyDraft);
              router.push("/");
            }}
            onRename={async (id, title) => {
              await api.rename(id, title).catch(() => {});
              if (conv?.id === id) setConv({ ...conv, title });
              refreshList();
            }}
            onDelete={async (id) => {
              try {
                await api.remove(id);
                if (conv?.id === id) router.push("/");
                refreshList();
              } catch (err) {
                setSendError({
                  message: err instanceof ApiError ? err.message : "Couldn't delete that chat.",
                  payload: { text: "", attachments: [], refs: [], refMode: "edit" },
                });
              }
            }}
          />
        </div>
      </aside>
      {drawer ? <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setDrawer(false)} /> : null}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
          <Button size="icon" variant="ghost" className="md:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Menu className="h-4 w-4" />
          </Button>
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{conv?.title ?? ""}</h2>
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
              className="flex-1 overflow-y-auto"
              onScroll={(e) => {
                const el = e.currentTarget;
                atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
              }}
            >
              <div ref={contentRef} className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6">
                {convState === "loading" ? (
                  <div className="space-y-4">
                    <div className="shimmer ml-auto h-10 w-2/3 rounded-2xl" />
                    <div className="shimmer h-64 w-full rounded-xl" />
                  </div>
                ) : null}
                {convState === "missing" ? (
                  <div className="py-20 text-center">
                    <p className="text-muted-foreground">This chat doesn&apos;t exist anymore.</p>
                    <Button variant="primary" className="mt-4" onClick={() => router.push("/")}>
                      Start a new chat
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
                        onRetry={retry}
                      />
                    ))
                  : null}
              </div>
            </div>
            {convState !== "missing" ? (
              <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-4">{composer}</div>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
