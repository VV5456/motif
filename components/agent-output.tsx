"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import type {
  AgentActivity,
  AgentAnswer,
  AgentArtifact,
  AgentOperation,
  AgentOutputItem,
  AgentResponseView,
} from "@/lib/agent/types";
import { artifactMedia, isStopped } from "@/lib/agent/view";
import { ApprovalCard } from "./cards/approval-card";
import { MediaCard, OriginalThumb, PendingCard, type ResultActions } from "./cards/media-card";
import { BlockView } from "./cards/plan-steps";
import { QuestionCard } from "./cards/question-card";
import { StepRow } from "./cards/step-row";
import { WorkLog } from "./cards/work-log";

type Group =
  | { kind: "steps"; key: string; ops: AgentOperation[] }
  | { kind: "media"; key: string; artifacts: AgentArtifact[]; pending: number }
  | { kind: "item"; key: string; item: AgentOutputItem };

/**
 * fal lists results after all the text, however early they finished, while the text says
 * "ready above". Put each result right after the step that made it.
 */
function resultsByStep(output: AgentOutputItem[]): AgentOutputItem[] {
  const steps = new Set(output.filter((i) => i.type === "fal.operation").map((i) => i.id));
  const made = new Map<string, AgentArtifact[]>();
  const rest: AgentOutputItem[] = [];
  for (const item of output) {
    if (item.type === "fal.artifact" && item.produced_by && steps.has(item.produced_by)) {
      made.set(item.produced_by, [...(made.get(item.produced_by) ?? []), item]);
    } else {
      rest.push(item);
    }
  }
  return rest.flatMap((item) => [item, ...(made.get(item.id) ?? [])]);
}

/** How many results a step still owes, so each can hold its place. */
function owed(op: AgentOperation): number {
  if (op.kind !== "generation" || (op.status !== "in_progress" && op.status !== "queued")) return 0;
  return Math.max(0, (op.progress?.total ?? 1) - op.artifact_ids.length);
}

/** Consecutive steps form one list and consecutive results share one grid. */
function group(output: AgentOutputItem[], live: boolean): Group[] {
  const groups: Group[] = [];
  let pending: { key: string; count: number } | null = null;
  const placePending = () => {
    if (!pending) return;
    const last = groups[groups.length - 1];
    if (last?.kind === "media") last.pending += pending.count;
    else groups.push({ kind: "media", key: pending.key, artifacts: [], pending: pending.count });
    pending = null;
  };
  for (const item of output) {
    if (item.type !== "fal.artifact") placePending();
    const last = groups[groups.length - 1];
    if (item.type === "fal.operation") {
      if (last?.kind === "steps") last.ops.push(item);
      else groups.push({ kind: "steps", key: item.id, ops: [item] });
      const count = live ? owed(item) : 0;
      // Same key as the finished group, so the layout stays put when results arrive.
      if (count) pending = { key: `${item.id}-results`, count };
    } else if (item.type === "fal.artifact" && artifactMedia(item)) {
      if (last?.kind === "media") last.artifacts.push(item);
      else groups.push({ kind: "media", key: `${item.produced_by ?? item.id}-results`, artifacts: [item], pending: 0 });
    } else {
      groups.push({ kind: "item", key: item.id, item });
    }
  }
  placePending();
  return groups;
}

export interface AnswerState {
  pendingId: string | null;
  error: string | null;
}

/** Renders a response snapshot as is: each output item maps to one component. */
export function AgentOutput({
  snapshot,
  demo,
  actions,
  answerState,
  onAnswer,
  originals,
  busy,
  live = true,
  since,
}: {
  snapshot: AgentResponseView;
  demo: boolean;
  actions: ResultActions;
  answerState: AnswerState;
  onAnswer: (inputRequestId: string, answer: AgentAnswer) => void;
  originals: { src: string; kind: "image" | "video" }[];
  busy: boolean;
  /** False when the run can no longer change (e.g. interrupted): no spinners. */
  live?: boolean;
  /** When the message was sent. Null hides the status, when we no longer know it. */
  since: number | null;
}) {
  const stopped = isStopped(snapshot);
  const running = snapshot.output.some(
    (i) => i.type === "fal.operation" && (i.status === "in_progress" || i.status === "queued"),
  );
  const pendingSubmission = snapshot.fal.pending_submission;
  const estimated = snapshot.usage?.cost?.estimated ?? null;

  return (
    <div className="space-y-3">
      <WorkLog activities={snapshot.fal.activities ?? []} live={live && !stopped} />
      {group(resultsByStep(snapshot.output), live && !stopped).map((g) => {
        if (g.kind === "steps") {
          return (
            <div key={g.key}>
              {g.ops.map((op) => (
                <StepRow
                  key={op.id}
                  op={!live && (op.status === "in_progress" || op.status === "queued") ? { ...op, status: "cancelled" } : op}
                />
              ))}
            </div>
          );
        }
        if (g.kind === "media") {
          const original = originals[0];
          const cards = g.artifacts.length + g.pending;
          const fill = cards > 1 && !original;
          const results = [
            ...g.artifacts.map((a) => (
              <MediaCard key={a.id} artifact={a} actions={actions} disabled={busy} sample={demo} fill={fill} />
            )),
            ...Array.from({ length: g.pending }, (_, i) => <PendingCard key={`pending-${i}`} fill={fill} />),
          ];
          if (!original) {
            return (
              <div key={g.key} className={fill ? "grid items-start gap-3 @xl:grid-cols-2" : undefined}>
                {results}
              </div>
            );
          }
          return (
            <div key={g.key} className="flex items-start gap-3">
              {/* Without room for both, the message above already shows the original. */}
              <div className="hidden w-40 shrink-0 @lg:block">
                <OriginalThumb src={original.src} kind={original.kind} />
              </div>
              <div className="min-w-0 flex-1 space-y-3">{results}</div>
            </div>
          );
        }
        const item = g.item;
        if (item.type === "message") {
          return (
            <div key={item.id} className="space-y-2">
              {item.content.map((part, idx) =>
                part.type === "output_text" ? (
                  <div key={idx} className="prose-agent text-[15px] leading-relaxed">
                    <ReactMarkdown>{part.text}</ReactMarkdown>
                  </div>
                ) : (
                  <BlockView key={part.id} block={part} />
                ),
              )}
            </div>
          );
        }
        if (item.type === "fal.input_request") {
          const pending = answerState.pendingId === item.id;
          const error =
            pendingSubmission?.input_request_id === item.id
              ? "Couldn't send your answer. Try again."
              : answerState.pendingId === null || pending
                ? answerState.error
                : null;
          return item.kind === "clarification" ? (
            <QuestionCard
              key={item.id}
              request={item}
              pending={pending}
              error={error}
              onAnswer={(a) => onAnswer(item.id, a)}
            />
          ) : (
            <ApprovalCard
              key={item.id}
              request={item}
              estimatedUsd={estimated}
              demo={demo}
              pending={pending}
              error={error}
              onAnswer={(a) => onAnswer(item.id, a)}
            />
          );
        }
        return null;
      })}
      {live && !stopped ? <ImageCount output={snapshot.output} /> : null}
      {live && !stopped && since !== null ? <StatusLine label={running ? null : workingLabel(snapshot)} since={since} /> : null}
    </div>
  );
}

/** fal labels its tools for developers ("Fetching model"); say what they mean for the user. */
const TOOL_LABELS: Record<string, string> = {
  get_model_schema: "Getting the image model ready…",
  search_models: "Looking for the right model…",
  list_skills: "Working out the best approach…",
  submit_single_model_run: "Starting your image…",
};

function activityLabel(activity: AgentActivity | undefined): string {
  if (!activity) return "Thinking…";
  return (activity.kind === "tool" && activity.name && TOOL_LABELS[activity.name]) || activity.label;
}

/** Overall progress when a request needs several separate generations. */
function ImageCount({ output }: { output: AgentOutputItem[] }) {
  const ops = output.filter((i) => i.type === "fal.operation" && i.kind === "generation") as AgentOperation[];
  if (ops.length < 2) return null;
  const ready = output.filter((i) => i.type === "fal.artifact" && artifactMedia(i)).length;
  const making = ops.filter((o) => o.status === "in_progress" || o.status === "queued").length;
  return (
    <p className="text-xs text-muted-foreground">
      {ready} {ready === 1 ? "image" : "images"} ready{making ? `, ${making} in progress` : ""}
    </p>
  );
}

function workingLabel(snapshot: AgentResponseView): string {
  if (snapshot.fal.phase === "cancelling") return "Stopping…";
  if (snapshot.fal.phase === "queued" || snapshot.status === "queued") return "Starting…";
  return activityLabel(snapshot.fal.activities?.findLast((a) => a.status === "running"));
}

/** Never a silent spinner: what's happening and for how long. No label when a step above already says it. */
export function StatusLine({ label, since }: { label: string | null; since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.round((now - since) / 1000));
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 text-sm text-muted-foreground">
      {label ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin text-accent" />
          <span role="status">{label}</span>
        </>
      ) : null}
      {s >= 2 ? (
        <span className="text-xs tabular-nums">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}</span>
      ) : null}
      {s >= 45 ? <span className="text-xs">Taking longer than usual. You can wait or press Stop.</span> : null}
    </div>
  );
}
