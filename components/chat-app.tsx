"use client";

import { ArrowDown, ImagePlus, ImageIcon, Images, Menu, Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AgentArtifact, AgentMode, RefMode, TurnStatus } from "@/lib/agent/types";
import { artifactFile, artifactMedia } from "@/lib/agent/view";
import {
  NO_FREE_PHOTO,
  mediaUrl,
  type ArtifactRefDTO,
  type AttachmentDTO,
  type ConfigDTO,
  type ConversationSummaryDTO,
  type ImageDTO,
  type TurnDTO,
} from "@/lib/api-types";
import { ApiError, api, goToSignIn, setAccount } from "@/lib/client-api";
import type { Shape } from "@/lib/shapes";
import { SampleBadge } from "./chrome";
import { Composer, emptyDraft, type ComposerHandle, type Draft } from "./composer";
import { DeletedPictures } from "./deleted-pictures";
import { ImagesView } from "./images-view";
import { MediaPanel } from "./media-panel";
import { Sidebar } from "./sidebar";
import { StartScreen } from "./start-screen";
import { SendingTurn, TurnView } from "./turn-view";
import { Button, Mark, buttonClass, cn } from "./ui";

interface Payload {
  text: string;
  attachments: AttachmentDTO[];
  refs: ArtifactRefDTO[];
  refMode: RefMode;
  shape: Shape | null;
  /** Another version of a message already sent. */
  again?: boolean;
}

/** The API takes at most this many earlier results per message. */
const MAX_REFS = 4;

function idFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/c\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Puts a picture in the message box to change. Back to Auto, so a small change doesn't also reshape it. */
function startEdit(draft: Draft, ref: ArtifactRefDTO): Draft {
  return { ...draft, refs: [ref], refMode: "edit", shape: null };
}

export function ChatApp({ initial }: { initial: ConfigDTO }) {
  const router = useRouter();
  const pathname = usePathname();
  const routeId = idFromPath(pathname);
  const onImages = pathname === "/images";
  /** What's on screen: a chat, My images, or null for the start screen. */
  const route = onImages ? "images" : routeId && `chat:${routeId}`;

  const [config, setConfig] = useState(initial);
  const { mode, username, freePhoto, canAddPhotos } = config;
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
  /** Goes up when a chat is renamed or deleted, so My images is read again. */
  const [listEdits, setListEdits] = useState(0);
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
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

  // The mode can change while the page is open, so it's read again whenever a run ends or fails.
  const refreshConfig = useCallback(() => {
    api
      .config()
      .then((c) => {
        setAccount(c.username);
        setConfig(c);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setAccount(initial.username);
    refreshList();
  }, [initial.username, refreshList]);

  // When the URL moves to a chat we don't hold, reset during render, then load it.
  // (After the first send, the URL moves to the chat we just created: nothing to reset.)
  if (route !== prevRoute) {
    setPrevRoute(route);
    if (routeId === null || routeId !== conv?.id) {
      setActive(null);
      setStopping(false);
      setSendError(null);
      setOutgoing(null);
      setDrawer(false);
      // Picked results and the shape belong to the chat we're leaving.
      setDraft((d) => (d.refs.length || d.shape ? { ...d, refs: [], shape: null } : d));
      setConv(null);
      setTurns([]);
      setResults({});
      setConvState(routeId ? "loading" : "idle");
    }
  }
  /** A picture chosen on My images, to edit once its chat has loaded. */
  const editNext = useRef<ImageDTO | null>(null);
  useEffect(() => {
    if (!routeId || convState !== "loading") return;
    let cancelled = false;
    api
      .conversation(routeId)
      .then((dto) => {
        if (cancelled) return;
        setConv({ id: dto.conversation.id, title: dto.conversation.title, mode: dto.conversation.mode });
        setTurns(dto.turns);
        setDeleted((d) => new Set([...d, ...dto.deletedPictures]));
        setConvState("idle");
        const image = editNext.current;
        editNext.current = null;
        if (image?.conversationId !== routeId) return;
        const ref: ArtifactRefDTO = { falArtifactId: image.id, mediaType: "image", previewUrl: mediaUrl(image.id) };
        setDraft((d) => startEdit(d, ref));
        composerRef.current?.focus();
      })
      .catch((err) => {
        if (!cancelled) setConvState(err instanceof ApiError && err.status === 404 ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [routeId, convState]);

  // What is on screen, so a slow send can't add its message to another one.
  const routeRef = useRef(route);
  useEffect(() => {
    routeRef.current = route;
  }, [route]);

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
        refreshConfig();
      }
    },
    [refreshConfig, refreshList],
  );

  const onResults = useCallback((turnId: string, found: AgentArtifact[]) => {
    setResults((r) => ({ ...r, [turnId]: found }));
  }, []);
  // Newest first. A photo sent again by Try again or Regenerate is listed once.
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
    // The shape stays, so the next picture in this chat matches.
    if (sentDraft) setDraft({ ...emptyDraft, shape: sentDraft.shape });
    const addTurn = (
      saved: { conversationId: string; turnId: string },
      rest: Pick<TurnDTO, "status" | "responseId" | "snapshot" | "errorMessage">,
      /** Null if it never got through to an engine. */
      madeBy: AgentMode | null,
    ) => {
      refreshList();
      if (!stillHere()) return;
      if (!conv) {
        // First message of a new chat: adopt the id and update the URL without remounting.
        setConv({ id: saved.conversationId, title: payload.text || "Image edit", mode: madeBy });
        window.history.replaceState(null, "", `/c/${saved.conversationId}`);
      } else if (madeBy) {
        setConv((c) => (c ? { ...c, mode: madeBy } : c));
      }
      setTurns((t) => [
        ...t,
        {
          id: saved.turnId,
          text: payload.text,
          attachments: payload.attachments,
          artifactRefs: payload.refs,
          refMode: payload.refMode,
          shape: payload.shape,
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
        shape: payload.shape,
        again: payload.again,
      });
      const here = stillHere();
      setConfig((c) => ({ ...c, mode: res.mode, freePhoto: c.freePhoto && "used" }));
      addTurn(
        res,
        { status: "running", responseId: res.responseId, snapshot: res.snapshot, errorMessage: null },
        res.mode,
      );
      if (here) setActive({ turnId: res.turnId, responseId: res.responseId, status: "running" });
    } catch (err) {
      refreshConfig();
      // The agent refused it, but the message is saved: show it in the thread with Try again.
      if (err instanceof ApiError && err.saved) {
        addTurn(err.saved, { status: "failed", responseId: null, snapshot: null, errorMessage: err.message }, null);
        return;
      }
      const message = err instanceof ApiError ? err.message : "Couldn't reach the agent.";
      if (!sentDraft) {
        // Sending again can't help once the allowance is used.
        const retry = err instanceof ApiError && err.code === "allowance" ? undefined : payload;
        if (stillHere()) setSendError({ message, retry });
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
    const { refs, refMode, shape } = draft;
    void send({ text: draft.text.trim(), attachments: ready, refs, refMode, shape }, draft);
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
      shape: turn.shape,
      again,
    });

  const refFor = (artifact: AgentArtifact): ArtifactRefDTO => ({
    falArtifactId: artifact.id,
    mediaType: artifactMedia(artifact) ?? "image",
    previewUrl: artifactFile(artifact) ? mediaUrl(artifact.id) : "",
  });

  const deletePicture = async (id: string) => {
    await api.removePicture(id);
    setDeleted((d) => new Set([...d, id]));
    setDraft((d) => ({ ...d, refs: d.refs.filter((r) => r.falArtifactId !== id) }));
    refreshList();
  };

  const actions = {
    onDelete: deletePicture,
    onEdit: (artifact: AgentArtifact) => {
      setDraft((d) => startEdit(d, refFor(artifact)));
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
    onDelete: deletePicture,
    onEdit: (a: AgentArtifact) => {
      closeMediaIfCovering();
      actions.onEdit(a);
    },
    onReference: (a: AgentArtifact) => {
      closeMediaIfCovering();
      actions.onReference(a);
    },
  };

  const pickIdea = (text: string) => {
    setDraft((d) => ({ ...d, text }));
    composerRef.current?.focus();
  };

  // ---- the chat list covers the page, so focus moves into it and back out ----
  const drawerRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (drawer) drawerRef.current?.querySelector<HTMLElement>("[data-close]")?.focus();
    else openerRef.current?.focus();
    if (!drawer) openerRef.current = null;
  }, [drawer]);
  const openDrawer = () => {
    openerRef.current = document.activeElement as HTMLElement | null;
    setDrawer(true);
  };
  /** Closes it to go somewhere else, so focus doesn't return to the menu button. */
  const leaveDrawer = () => {
    openerRef.current = null;
    setDrawer(false);
    setTimeout(() => composerRef.current?.focus());
  };

  // ---- stick to the bottom while new content streams in --------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastScroll = useRef({ top: 0, height: 0 });
  const [scrolledUp, setScrolledUp] = useState(false);
  const showEmpty = !route && turns.length === 0 && !outgoing;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    // The message box growing makes the chat shorter.
    observer.observe(el);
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
    setDraft(emptyDraft);
    router.push("/");
    leaveDrawer();
  };

  // A chat belongs to the engine that made it; the other one can show it but not continue it.
  const otherMode = !!(conv?.mode && conv.mode !== mode);
  const visiting = username === null;
  // A free photo is a new one, so a chat that already has a picture can't go on either.
  const freeDone = freePhoto !== null && (freePhoto !== "available" || made.length > 0);
  const busy = running || sending || otherMode || freeDone;
  const placeholder =
    draft.refs.length > 0
      ? draft.refMode === "edit"
        ? "What should change?"
        : "Describe the new picture"
      : running
        ? active?.status === "waiting"
          ? "Answer above to continue"
          : freeDone
            ? "Making your free photo"
            : "Write your next message"
        : !showEmpty
          ? "What next?"
          : draft.attachments.length > 0
            ? "Describe the change"
            : "Describe it";
  // On the start screen, a photo that was just added fills the background.
  const added = draft.attachments.find((a) => a.status !== "error");
  const photo = added?.localPreview ?? (added?.dto?.kind === "image" ? added.dto.previewUrl : null);
  const panel = cn(
    "flex flex-wrap items-center gap-3 rounded-[28px] py-2 pr-2 pl-5",
    showEmpty ? "bg-panel/90 backdrop-blur-2xl" : "bg-surface",
  );

  const problem = sendError ? (
    <div role="alert" className={cn(panel, "mb-2 gap-1")}>
      <span className="min-w-52 flex-1 py-1.5 text-danger">{sendError.message}</span>
      {sendError.retry ? (
        <Button variant="primary" onClick={() => send(sendError.retry!)} disabled={busy}>
          Try again
        </Button>
      ) : null}
      <Button size="icon" variant="ghost" aria-label="Dismiss" title="Dismiss" onClick={() => setSendError(null)}>
        <X className="h-5 w-5" />
      </Button>
    </div>
  ) : null;

  // A run that was already going can still be stopped, so the message box stays until it ends.
  const composer = freeDone && !running && !sending ? (
    <div className={panel}>
      <span className="min-w-52 flex-1 py-1.5">
        {freePhoto === "available" || (freePhoto === "used" && conv?.mode === "live")
          ? "That was your free photo. Sign in to make more."
          : NO_FREE_PHOTO[freePhoto]}
      </span>
      <Link href="/login" className={buttonClass("primary")}>
        Sign in
      </Link>
    </div>
  ) : otherMode && !running ? (
    <div className={panel}>
      <span className="min-w-52 flex-1 py-1.5">
        {conv?.mode === "mock"
          ? "This chat has sample pictures. Start a new chat to make real ones."
          : "This chat can be viewed but not continued right now. Start a new one."}
      </span>
      <Button variant="primary" onClick={newChat}>
        New chat
      </Button>
    </div>
  ) : (
    <>
      {problem}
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
        canAddPhotos={canAddPhotos}
        sample={(conv?.mode ?? mode) === "mock"}
        glass={showEmpty}
        placeholder={placeholder}
      />
      {visiting && showEmpty ? (
        // One line, no wider than the message box, so a narrow box gets a shorter one.
        <p className="@container mt-3 px-5 text-[15px] whitespace-nowrap text-foreground/85">
          <span className="@[590px]:hidden">
            {freePhoto === "available" ? "1 free photo. Sign in to make more." : "Showing sample pictures for now."}
          </span>
          <span className="hidden @[590px]:inline">
            {freePhoto === "available"
              ? "1 free photo without signing in. Sign in to make more, edit photos and save your chats."
              : "You'll get sample pictures for now, whatever you ask for. Sign in to keep your chats."}
          </span>
        </p>
      ) : null}
    </>
  );
  const canShowMedia = !showEmpty && !onImages && convState !== "missing" && convState !== "error";

  return (
    <DeletedPictures value={deleted}>
      <div
        className="relative flex h-dvh overflow-hidden"
        onKeyDown={(e) => {
          // Escape in the full-size view only closes that view.
          if (e.key !== "Escape" || (e.target as Element).closest("dialog")) return;
          setDrawer(false);
          closeMediaIfCovering();
        }}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDropping(!otherMode && !onImages && canAddPhotos);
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
          <div className="pointer-events-none fixed inset-0 z-50 bg-background/85 p-4">
            <div className="flex h-full flex-col items-center justify-center gap-6 rounded-[28px] border-2 border-dashed border-foreground text-center">
              <ImagePlus className="h-12 w-12" strokeWidth={1.5} />
              <p className="text-[34px] leading-tight font-medium tracking-tight text-balance sm:text-[56px]">
                Drop your photo to use it
              </p>
            </div>
          </div>
        ) : null}

        {/* The chat list slides over the page. */}
        <div
          aria-hidden
          onClick={() => setDrawer(false)}
          className={cn(
            "fixed inset-0 z-40 bg-black/60 transition-opacity duration-200",
            !drawer && "pointer-events-none opacity-0",
          )}
        />
        <aside
          ref={drawerRef}
          inert={!drawer}
          className={cn(
            "fixed inset-y-0 left-0 z-40 w-full bg-panel transition-transform duration-200 motion-reduce:transition-none sm:w-[400px] sm:rounded-r-[28px]",
            !drawer && "-translate-x-full",
          )}
        >
          <Sidebar
            conversations={conversations}
            activeId={conv?.id ?? null}
            state={listState}
            username={username}
            onSignOut={async () => {
              try {
                await api.signOut();
                goToSignIn();
              } catch {
                setDrawer(false);
                setSendError({ message: "Couldn't sign you out. Try again." });
              }
            }}
            onReload={refreshList}
            onClose={() => setDrawer(false)}
            onSelect={(id) => {
              router.push(`/c/${id}`);
              leaveDrawer();
            }}
            onNew={newChat}
            onImages={leaveDrawer}
            imagesOpen={onImages}
            onRename={async (id, title) => {
              try {
                await api.rename(id, title);
                setConv((c) => (c?.id === id ? { ...c, title } : c));
                refreshList();
                setListEdits((n) => n + 1);
              } catch {
                setSendError({ message: "Couldn't rename that chat. Try again." });
              }
            }}
            onDelete={async (id) => {
              try {
                await api.remove(id);
                if (conv?.id === id) router.push("/");
                refreshList();
                setListEdits((n) => n + 1);
              } catch (err) {
                setSendError({
                  message: err instanceof ApiError ? err.message : "Couldn't delete that chat.",
                });
              }
            }}
          />
        </aside>

        <main inert={drawer} className="flex min-w-0 flex-1 flex-col">
          {showEmpty ? (
            <StartScreen
              photo={photo}
              onIdea={pickIdea}
              menu={
                <>
                  <Button variant="glass" aria-label="Your chats" onClick={openDrawer}>
                    <Menu className="h-5 w-5" />
                    <span className="hidden sm:inline">Your chats</span>
                  </Button>
                  {/* On phones it's in the chat list. */}
                  <Link href="/images" className={buttonClass("glass", "md", "hidden sm:inline-flex")}>
                    <Images className="h-5 w-5" /> My images
                  </Link>
                </>
              }
              account={
                <>
                  {mode === "mock" ? <SampleBadge glass className={cn(visiting && "hidden sm:block")} /> : null}
                  {visiting ? (
                    <Link href="/login" className={buttonClass("primary")}>
                      Sign in
                    </Link>
                  ) : null}
                </>
              }
            >
              {composer}
            </StartScreen>
          ) : (
            <>
              <header className="flex shrink-0 items-center gap-3 p-2 sm:px-5 sm:py-3">
                <div className="flex flex-1 items-center gap-1">
                  <button
                    type="button"
                    title="Start a new chat"
                    onClick={newChat}
                    className="flex h-11 cursor-pointer items-center gap-2.5 rounded-full px-2 text-xl font-semibold tracking-tight transition hover:text-foreground/80"
                  >
                    <Mark /> Motif
                  </button>
                  <Button size="icon" variant="ghost" aria-label="Your chats" title="Your chats" onClick={openDrawer}>
                    <Menu className="h-[22px] w-[22px]" />
                  </Button>
                </div>
                {!onImages ? (
                  <h1 className="min-w-0 truncate font-medium text-muted-foreground max-sm:sr-only sm:max-w-[45%]">
                    {conv?.title ?? outgoing?.text ?? ""}
                  </h1>
                ) : null}
                <div className="flex flex-1 items-center justify-end gap-1">
                  {(conv?.mode ?? mode) === "mock" ? <SampleBadge className="mr-1 hidden min-[440px]:block" /> : null}
                  {canShowMedia ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className={cn(mediaOpen && "bg-surface-2")}
                      aria-label={mediaOpen ? "Hide media" : "Show media"}
                      aria-expanded={mediaOpen}
                      title="Media in this chat"
                      onClick={() => setMediaOpen(!mediaOpen)}
                    >
                      <ImageIcon className="h-[22px] w-[22px]" />
                    </Button>
                  ) : null}
                  <Button size="icon" variant="ghost" aria-label="New chat" title="New chat" onClick={newChat}>
                    <Plus className="h-[22px] w-[22px]" />
                  </Button>
                  {visiting ? (
                    <Link href="/login" className={buttonClass("primary", "md", "ml-1 hidden sm:inline-flex")}>
                      Sign in
                    </Link>
                  ) : null}
                </div>
              </header>
              {onImages ? (
                <>
                  {problem ? <div className="px-4 sm:px-7">{problem}</div> : null}
                  <ImagesView
                    key={listEdits}
                    // A free photo can't be edited, and a chat only continues with the engine that made it.
                    canEdit={(image) => image.mode === mode && freePhoto === null}
                    onEdit={(image) => {
                      editNext.current = image;
                      router.push(`/c/${image.conversationId}`);
                    }}
                    onDelete={deletePicture}
                    onNew={newChat}
                    visiting={visiting}
                  />
                </>
              ) : (
                <>
                  <div
                    ref={scrollRef}
                    className="fade-edges flex-1 [scrollbar-gutter:stable_both-edges] overflow-y-auto overscroll-contain"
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
                    <div
                      ref={contentRef}
                      className="mx-auto w-full max-w-[816px] space-y-9 px-4 py-7 text-[17px] leading-normal sm:px-7"
                    >
                      {convState === "loading" ? (
                        <div className="space-y-4">
                          <div className="ml-auto h-12 w-1/2 animate-pulse rounded-3xl bg-surface" />
                          <div className="aspect-square w-full max-w-[440px] animate-pulse rounded-[22px] bg-panel" />
                        </div>
                      ) : null}
                      {convState === "missing" ? (
                        <div className="py-20 text-center">
                          <p className="text-2xl font-medium tracking-tight text-balance">
                            {visiting ? "Sign in to open this chat." : "This chat doesn\u2019t exist anymore."}
                          </p>
                          {visiting ? (
                            <Link href="/login" className={buttonClass("primary", "lg", "mt-6")}>
                              Sign in
                            </Link>
                          ) : (
                            <Button size="lg" variant="primary" className="mt-6" onClick={newChat}>
                              Start a new chat
                            </Button>
                          )}
                        </div>
                      ) : null}
                      {convState === "error" ? (
                        <div className="py-20 text-center">
                          <p className="text-2xl font-medium tracking-tight text-balance">
                            Couldn&apos;t load this chat. Check that the app is still running.
                          </p>
                          <Button size="lg" variant="primary" className="mt-6" onClick={() => setConvState("loading")}>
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
                            shape: outgoing.shape,
                            since: outgoing.since,
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                  {convState === "idle" || convState === "loading" ? (
                    <div className="relative mx-auto w-full max-w-[816px] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-7 sm:pb-6">
                      {scrolledUp ? (
                        <Button
                          size="icon"
                          aria-label="Scroll to the latest"
                          title="Scroll to the latest"
                          className="absolute -top-14 left-1/2 -translate-x-1/2 bg-surface-2 shadow-lg shadow-black/40 hover:bg-border"
                          onClick={() =>
                            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
                          }
                        >
                          <ArrowDown className="h-5 w-5" />
                        </Button>
                      ) : null}
                      {composer}
                    </div>
                  ) : null}
                </>
              )}
            </>
          )}
        </main>

        {/* A column on wide screens; over the chat on smaller ones. */}
        {mediaOpen && canShowMedia ? (
          <>
            <div className="fixed inset-0 z-30 bg-black/60 xl:hidden" onClick={() => setMediaOpen(false)} />
            <aside
              aria-label="Media in this chat"
              inert={drawer}
              className="fixed inset-y-0 right-0 z-30 w-full bg-panel sm:w-[360px] sm:rounded-l-[28px] xl:static xl:my-3 xl:mr-3 xl:w-80 xl:shrink-0 xl:rounded-[28px]"
            >
              <MediaPanel
                results={made.filter((a) => !deleted.has(a.id))}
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
    </DeletedPictures>
  );
}
