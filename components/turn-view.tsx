"use client";

/* eslint-disable @next/next/no-img-element -- previews come from our own API */
import { AlertTriangle, Ban, ImageIcon, Link2, RefreshCw, RotateCcw, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useResponseStream } from "@/hooks/use-response-stream";
import type { AgentAnswer, AgentArtifact, AgentResponseView, TurnStatus } from "@/lib/agent/types";
import { artifactMedia, generationRequestIds, isTerminal, modelName, responseCostUsd, responseError, turnStatusFor } from "@/lib/agent/view";
import type { TurnDTO } from "@/lib/api-types";
import { ApiError, api } from "@/lib/client-api";
import { AgentOutput, StatusLine, type AnswerState } from "./agent-output";
import type { ResultActions } from "./cards/media-card";
import { Button, Mark, formatUsd } from "./ui";

interface Ended {
  status: TurnStatus;
  error: string | null;
}

/**
 * The server can end a turn whose last snapshot still says "running": the app restarted,
 * or fal rejected the stream. That stored status wins, so no spinner is left behind.
 */
function endedEarly(status: string, error: string | null, snapshot: AgentResponseView | null): Ended | null {
  if (status !== "interrupted" && status !== "failed" && status !== "cancelled") return null;
  return snapshot && isTerminal(snapshot) ? null : { status, error };
}

export function TurnView({
  turn,
  demo,
  actions,
  busy,
  refresh,
  onStatus,
  onResults,
  onRetry,
  onRegenerate,
}: {
  turn: TurnDTO;
  demo: boolean;
  actions: ResultActions;
  busy: boolean;
  /** Changes when the run must be read again, e.g. after Stop. */
  refresh: number;
  onStatus: (turnId: string, status: TurnStatus, responseId: string | null) => void;
  /** Reports results as they arrive, for the media panel. */
  onResults: (turnId: string, results: AgentArtifact[]) => void;
  onRetry: (turn: TurnDTO) => void;
  onRegenerate: (turn: TurnDTO) => void;
}) {
  const [ended, setEnded] = useState(() => endedEarly(turn.status, turn.errorMessage, turn.snapshot));
  const [settledCost, setSettledCost] = useState(turn.costUsd);
  const [answerState, setAnswerState] = useState<AnswerState>({ pendingId: null, error: null });

  const initialStatus = turn.snapshot ? turnStatusFor(turn.snapshot) : turn.status;
  const { snapshot, state, setSnapshot, reopen } = useResponseStream({
    responseId: turn.responseId,
    initial: turn.snapshot,
    // Stream whenever the turn might still change. A waiting turn re-streams after answering.
    active: !ended && (initialStatus === "running" || initialStatus === "waiting"),
    refresh,
    onEnd: (last, end) => {
      setEnded(endedEarly(end.status, end.error ?? null, last));
      if (end.costUsd != null) setSettledCost(end.costUsd);
    },
  });

  const status: TurnStatus = ended?.status ?? (snapshot ? turnStatusFor(snapshot) : turn.status);

  // Tell the chat which turn is active, so the composer can swap Send for Stop.
  const reported = useRef<string>("");
  useEffect(() => {
    const key = `${status}:${turn.responseId}`;
    if (reported.current === key) return;
    reported.current = key;
    onStatus(turn.id, status, turn.responseId);
  }, [status, turn.id, turn.responseId, onStatus]);

  const answer = async (inputRequestId: string, a: AgentAnswer) => {
    if (!turn.responseId) return;
    setAnswerState({ pendingId: inputRequestId, error: null });
    try {
      const res = await api.answer(turn.responseId, inputRequestId, a);
      setSnapshot(res.snapshot);
      setAnswerState({ pendingId: null, error: null });
      reopen();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Couldn't send your answer. Try again.";
      setAnswerState({ pendingId: null, error: message });
      // A stale question: pull the latest snapshot so the card refreshes.
      if (err instanceof ApiError && err.status === 409) reopen();
    }
  };

  const originals = [
    ...turn.attachments
      .filter((a) => a.kind === "image" || (a.kind === "url" && a.mimeType?.startsWith("image")))
      .map((a) => ({ src: a.previewUrl, kind: "image" as const })),
    // A reference guides a new image, so it isn't the "before" of the result.
    ...(turn.refMode === "edit" ? turn.artifactRefs : []).map((r) => ({ src: r.previewUrl, kind: r.mediaType })),
  ];
  const cost = settledCost ?? (snapshot && snapshot.status !== "in_progress" ? responseCostUsd(snapshot) : null);
  const finished = status === "completed" || status === "failed" || status === "cancelled";
  const costPending = useLateCost(
    turn.responseId,
    !demo && finished && cost === null && !!snapshot && generationRequestIds(snapshot).length > 0,
    setSettledCost,
  );
  const results = (snapshot?.artifacts ?? []).filter((a) => artifactMedia(a));
  const reportedResults = useRef("");
  useEffect(() => {
    const key = results.map((r) => r.id).join();
    if (reportedResults.current === key) return;
    reportedResults.current = key;
    onResults(turn.id, results);
  });
  const models = [...new Set(results.map(modelName).filter((m) => m !== null))];
  const errorMessage = ended?.error ?? (snapshot && responseError(snapshot)) ?? turn.errorMessage;

  return (
    <div className="space-y-4">
      <UserBubble turn={turn} />

      <AgentRow>
          {snapshot ? (
            <AgentOutput
              snapshot={snapshot}
              demo={demo}
              actions={actions}
              answerState={answerState}
              onAnswer={answer}
              originals={originals}
              busy={busy}
              live={!ended}
              since={state === "lost" ? null : turn.createdAt}
            />
          ) : null}

          {state === "reconnecting" ? (
            <Notice icon={<WifiOff className="h-4 w-4" />}>Connection dropped. Reconnecting…</Notice>
          ) : null}
          {state === "lost" ? (
            <Notice icon={<WifiOff className="h-4 w-4" />} tone="danger">
              Lost the connection to the agent.
              <Button size="sm" variant="outline" onClick={reopen}>
                Reconnect
              </Button>
            </Notice>
          ) : null}

          {status === "failed" ? (
            <div className="rounded-xl border border-danger/30 bg-danger-soft/50 p-3">
              <div className="flex items-start gap-2 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <p>{errorMessage ?? "Something went wrong while making this."}</p>
              </div>
              <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => onRetry(turn)}>
                <RotateCcw className="h-4 w-4" /> Retry
              </Button>
            </div>
          ) : null}

          {status === "interrupted" ? (
            <div className="rounded-xl border border-border bg-surface p-3 text-sm">
              <p className="text-muted-foreground">
                This run stopped because the app restarted, so nothing more will arrive.
              </p>
              <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => onRetry(turn)}>
                <RotateCcw className="h-4 w-4" /> Retry
              </Button>
            </div>
          ) : null}

          {status === "cancelled" ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Ban className="h-4 w-4" /> Stopped. Nothing else will be generated.
              </span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRetry(turn)}>
                <RotateCcw className="h-4 w-4" /> Run again
              </Button>
            </div>
          ) : null}

          {finished ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {status === "completed" && results.length > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  title="Make another version of this"
                  onClick={() => onRegenerate(turn)}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Regenerate
                </Button>
              ) : null}
              {models.length > 0 ? <span>{models.join(", ")}</span> : null}
              {costPending ? <span>Checking the cost…</span> : null}
              {cost !== null && (demo || cost > 0) ? (
                <span>
                  Cost {formatUsd(cost)}
                  {demo ? " (demo, no credits used)" : null}
                </span>
              ) : null}
            </div>
          ) : null}
      </AgentRow>
    </div>
  );
}

/** fal prices a generation after it finishes, so ask a few times, further and further apart. */
const COST_CHECKS_MS = [2_000, 5_000, 12_000, 30_000, 75_000];

function useLateCost(responseId: string | null, missing: boolean, onCost: (usd: number) => void) {
  const [checking, setChecking] = useState(true);
  const onCostRef = useRef(onCost);
  useEffect(() => {
    onCostRef.current = onCost;
  });
  useEffect(() => {
    if (!responseId || !missing) return;
    const timers = COST_CHECKS_MS.map((ms, i) =>
      setTimeout(async () => {
        const res = await api.cost(responseId).catch(() => null);
        if (res && res.costUsd !== null) onCostRef.current(res.costUsd);
        else if (i === COST_CHECKS_MS.length - 1) setChecking(false);
      }, ms),
    );
    return () => timers.forEach(clearTimeout);
  }, [responseId, missing]);
  return missing && checking;
}

/** A message on its way to the agent, shown at once so sending never feels stuck. */
export function SendingTurn({ turn }: { turn: SentMessage & { since: number } }) {
  return (
    <div className="space-y-4">
      <UserBubble turn={turn} />
      <AgentRow>
        <StatusLine label="Sending…" since={turn.since} />
      </AgentRow>
    </div>
  );
}

function AgentRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Mark className="mt-1 hidden h-5 w-5 shrink-0 sm:block" />
      <div className="@container min-w-0 flex-1 space-y-3">{children}</div>
    </div>
  );
}

type SentMessage = Pick<TurnDTO, "text" | "attachments" | "artifactRefs" | "refMode">;

function UserBubble({ turn }: { turn: SentMessage }) {
  const hasMedia = turn.attachments.length > 0 || turn.artifactRefs.length > 0;
  return (
    <div className="flex flex-col items-end gap-2">
      {hasMedia ? (
        <div className="flex flex-wrap justify-end gap-2">
          {turn.attachments.map((a) =>
            a.kind === "url" && !a.mimeType?.startsWith("image") ? (
              <span key={a.id} className="inline-flex max-w-64 items-center gap-1.5 truncate rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs">
                <Link2 className="h-3.5 w-3.5 shrink-0" />
                {a.name}
              </span>
            ) : a.kind === "video" ? (
              <video key={a.id} src={a.previewUrl} muted className="h-20 w-20 rounded-lg border border-border object-cover" />
            ) : (
              <img key={a.id} src={a.previewUrl} alt={a.name ?? "Attachment"} className="h-20 w-20 rounded-lg border border-border object-cover" />
            ),
          )}
          {turn.artifactRefs.map((r) => (
            <div key={r.falArtifactId} className="relative">
              {r.mediaType === "video" ? (
                <video src={r.previewUrl} muted className="h-20 w-20 rounded-lg border border-border object-cover" />
              ) : (
                <img src={r.previewUrl} alt="Earlier result" className="h-20 w-20 rounded-lg border border-border object-cover" />
              )}
              <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded bg-black/60 px-1 text-[10px] text-white">
                <ImageIcon className="h-2.5 w-2.5" /> {turn.refMode === "edit" ? "editing" : "reference"}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {turn.text ? (
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-surface-2 px-4 py-2.5 text-[15px] break-words">
          {turn.text}
        </div>
      ) : null}
    </div>
  );
}

function Notice({
  icon,
  children,
  tone,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
  tone?: "danger";
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 text-sm ${tone === "danger" ? "text-danger" : "text-muted-foreground"}`}
    >
      {icon}
      {children}
    </div>
  );
}
