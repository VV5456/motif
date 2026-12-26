"use client";

/* eslint-disable @next/next/no-img-element -- previews come from our own API */
import { Link2, RotateCw, Trash2, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useResponseStream } from "@/hooks/use-response-stream";
import type { AgentAnswer, AgentArtifact, AgentResponseView, TurnStatus } from "@/lib/agent/types";
import {
  artifactMedia,
  generationRequestIds,
  isTerminal,
  modelName,
  responseCostUsd,
  responseError,
  turnStatusFor,
} from "@/lib/agent/view";
import type { TurnDTO } from "@/lib/api-types";
import { ApiError, api } from "@/lib/client-api";
import { AgentOutput, StatusLine, type AnswerState } from "./agent-output";
import type { ResultActions } from "./cards/media-card";
import { useDeletedPictures } from "./deleted-pictures";
import { shapeLabel } from "@/lib/shapes";
import { ShapeIcon } from "./shape-picker";
import { Button, cn, formatUsd } from "./ui";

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

  const deleted = useDeletedPictures();
  const originals = [
    ...turn.attachments
      .filter((a) => a.kind === "image" || (a.kind === "url" && a.mimeType?.startsWith("image")))
      .map((a) => ({ src: a.previewUrl, kind: "image" as const })),
    // A reference guides a new image, so it isn't the "before" of the result.
    ...(turn.refMode === "edit" ? turn.artifactRefs : [])
      .filter((r) => !deleted.has(r.falArtifactId))
      .map((r) => ({ src: r.previewUrl, kind: r.mediaType })),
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

  const canRegenerate = status === "completed" && results.length > 0;
  const regenerate = () => onRegenerate(turn);
  const costText =
    cost !== null && (demo || cost > 0) ? `Cost ${formatUsd(cost)}${demo ? " (sample, nothing charged)" : ""}` : null;

  return (
    <div className="space-y-4">
      <UserBubble turn={turn} />
      <div className="@container space-y-4">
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
            onRegenerate={canRegenerate && results.length === 1 ? regenerate : undefined}
          />
        ) : null}

        {state === "reconnecting" ? (
          <p role="status" className="flex items-center gap-2.5 text-muted-foreground">
            <WifiOff className="h-5 w-5" /> Connection dropped. Reconnecting…
          </p>
        ) : null}
        {state === "lost" ? (
          <Problem title="Connection lost" text="The agent may still be working. Reconnect to see where it is.">
            <Button size="lg" variant="primary" onClick={reopen}>
              Reconnect
            </Button>
          </Problem>
        ) : null}

        {status === "failed" ? (
          <Problem title="That one didn’t work" text={errorMessage ?? "Something went wrong while making this."}>
            <Button size="lg" variant="primary" disabled={busy} onClick={() => onRetry(turn)}>
              Try again
            </Button>
          </Problem>
        ) : null}
        {status === "interrupted" ? (
          <Problem
            title="This was interrupted"
            text="The app restarted while this was running, so nothing more will arrive."
          >
            <Button size="lg" variant="primary" disabled={busy} onClick={() => onRetry(turn)}>
              Try again
            </Button>
          </Problem>
        ) : null}
        {status === "cancelled" ? (
          <Problem title="Stopped" text="Nothing else will be made.">
            <Button size="lg" disabled={busy} onClick={() => onRetry(turn)}>
              Run again
            </Button>
          </Problem>
        ) : null}

        {canRegenerate && results.length > 1 ? (
          <Button disabled={busy} title="Make another version of these" onClick={regenerate}>
            <RotateCw className="h-[18px] w-[18px]" /> {results.length === 2 ? "Regenerate both" : "Regenerate all"}
          </Button>
        ) : null}
        {finished && (models.length > 0 || costPending || costText) ? (
          <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            {models.length > 0 ? <span>{models.join(", ")}</span> : null}
            {costPending ? <span>Checking the cost…</span> : null}
            {costText ? <span>{costText}</span> : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Problem({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-start gap-4 pt-1.5">
      <h3 className="text-[28px] leading-tight font-medium tracking-tight">{title}</h3>
      <p className="text-pretty break-words">{text}</p>
      {children}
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
      <StatusLine label="Sending…" since={turn.since} />
    </div>
  );
}

type SentMessage = Pick<TurnDTO, "text" | "attachments" | "artifactRefs" | "refMode" | "shape">;

function UserBubble({ turn }: { turn: SentMessage }) {
  const deleted = useDeletedPictures();
  const hasMedia = turn.attachments.length > 0 || turn.artifactRefs.length > 0;
  const thumb = "h-[88px] w-[88px] rounded-2xl object-cover";
  return (
    <div className="flex flex-col items-end gap-2">
      {hasMedia ? (
        <div className="flex flex-wrap justify-end gap-2">
          {turn.attachments.map((a) =>
            a.kind === "url" && !a.mimeType?.startsWith("image") ? (
              <span
                key={a.id}
                className="inline-flex max-w-64 items-center gap-2 rounded-full bg-surface px-4 py-2.5 text-[15px]"
              >
                <Link2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{a.name}</span>
              </span>
            ) : a.kind === "video" ? (
              <video key={a.id} src={a.previewUrl} muted className={thumb} />
            ) : (
              <img key={a.id} src={a.previewUrl} alt={a.name ?? "Your photo"} className={thumb} />
            ),
          )}
          {turn.artifactRefs.map((r) => (
            <figure key={r.falArtifactId}>
              {deleted.has(r.falArtifactId) ? (
                <span
                  title="You deleted this picture"
                  className={cn(thumb, "flex items-center justify-center bg-surface text-muted-foreground")}
                >
                  <Trash2 aria-label="Deleted picture" className="h-5 w-5" />
                </span>
              ) : r.mediaType === "video" ? (
                <video src={r.previewUrl} muted className={thumb} />
              ) : (
                <img src={r.previewUrl} alt="Earlier result" className={thumb} />
              )}
              <figcaption className="mt-1 text-center text-sm text-muted-foreground">
                {turn.refMode === "edit" ? "Editing" : "Reference"}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      {turn.text ? (
        <div className="max-w-[84%] rounded-3xl bg-surface-2 px-5 py-3 break-words whitespace-pre-wrap sm:max-w-[70%]">
          {turn.text}
        </div>
      ) : null}
      {turn.shape ? (
        <p className="flex items-center gap-1.5 px-2 text-sm text-muted-foreground">
          <ShapeIcon shape={turn.shape} className="h-4 w-4" />
          <span className="sr-only">Shape: </span>
          {shapeLabel(turn.shape)}
        </p>
      ) : null}
    </div>
  );
}
