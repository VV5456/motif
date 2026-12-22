"use client";

import ReactMarkdown from "react-markdown";
import type {
  AgentActivity,
  AgentAnswer,
  AgentArtifact,
  AgentBlock,
  AgentOperation,
  AgentOutputItem,
  AgentResponseView,
} from "@/lib/agent/types";
import { artifactMedia, isStopped, isTerminal } from "@/lib/agent/view";
import { ApprovalCard } from "./cards/approval-card";
import { MediaCard, OriginalThumb, PendingCard, type ResultActions } from "./cards/media-card";
import { BlockView } from "./cards/plan-steps";
import { QuestionCard } from "./cards/question-card";
import { stepLabel } from "./cards/step-row";
import { WorkLog } from "./cards/work-log";
import { Tiles, formatElapsed, useElapsed } from "./ui";

type Group =
  | { kind: "media"; key: string; artifacts: AgentArtifact[]; pending: number; label: string | null }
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

type MessagePart = Extract<AgentOutputItem, { type: "message" }>["content"][number];

function isPlan(part: MessagePart): part is AgentBlock {
  return part.type !== "output_text" && part.kind === "plan";
}

/** Plans and steps go in the work log. What's left is the reply, where results next to each other share one grid. */
function group(output: AgentOutputItem[], live: boolean): Group[] {
  const groups: Group[] = [];
  let pending: { key: string; count: number; label: string } | null = null;
  const placePending = () => {
    if (!pending) return;
    const last = groups[groups.length - 1];
    if (last?.kind === "media") {
      last.pending += pending.count;
      last.label ??= pending.label;
    } else {
      groups.push({ kind: "media", key: pending.key, artifacts: [], pending: pending.count, label: pending.label });
    }
    pending = null;
  };
  for (const item of output) {
    if (item.type !== "fal.artifact") placePending();
    const last = groups[groups.length - 1];
    if (item.type === "fal.operation") {
      const count = live ? owed(item) : 0;
      // Same key as the finished group, so the layout stays put when results arrive.
      if (count) pending = { key: `${item.id}-results`, count, label: stepLabel(item) };
    } else if (item.type === "fal.artifact" && artifactMedia(item)) {
      if (last?.kind === "media") last.artifacts.push(item);
      else
        groups.push({
          kind: "media",
          key: `${item.produced_by ?? item.id}-results`,
          artifacts: [item],
          pending: 0,
          label: null,
        });
    } else if (item.type === "message") {
      const content = item.content.filter((part) => !isPlan(part));
      if (content.length > 0) groups.push({ kind: "item", key: item.id, item: { ...item, content } });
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
  onRegenerate,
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
  /** Offered on the picture itself when there is only one. */
  onRegenerate?: () => void;
}) {
  const stopped = isStopped(snapshot);
  const working = live && !stopped;
  const isRunning = (op: AgentOperation) => op.status === "in_progress" || op.status === "queued";
  const ops = snapshot.output
    .filter((i): i is AgentOperation => i.type === "fal.operation")
    .map((op) => (!live && isRunning(op) ? { ...op, status: "cancelled" as const } : op));
  const plans = snapshot.output.flatMap((i) => (i.type === "message" ? i.content.filter(isPlan) : []));
  const running = ops.some(isRunning);
  const groups = group(resultsByStep(snapshot.output), working);
  const making = groups.some((g) => g.kind === "media" && g.pending > 0);
  const pendingSubmission = snapshot.fal.pending_submission;
  const estimated = snapshot.usage?.cost?.estimated ?? null;
  const original = originals[0];

  return (
    <div className="space-y-4">
      <WorkLog
        activities={snapshot.fal.activities ?? []}
        plans={plans}
        ops={ops}
        live={working}
        done={!live || isTerminal(snapshot)}
      />
      {groups.map((g) => {
        if (g.kind === "media") {
          const fill = g.artifacts.length + g.pending > 1;
          const thumb = original ? <OriginalThumb src={original.src} kind={original.kind} /> : null;
          return (
            <div key={g.key} className="space-y-4">
              <div className={fill ? "grid items-start gap-4 @md:grid-cols-2" : undefined}>
                {g.artifacts.map((a) => (
                  <MediaCard
                    key={a.id}
                    artifact={a}
                    actions={actions}
                    disabled={busy}
                    sample={demo}
                    fill={fill}
                    original={fill ? null : thumb}
                    onRegenerate={onRegenerate}
                  />
                ))}
                {Array.from({ length: g.pending }, (_, i) => (
                  <PendingCard
                    key={`pending-${i}`}
                    fill={fill}
                    label={i === 0 ? g.label : null}
                    since={since}
                    from={!fill && original?.kind === "image" ? original.src : undefined}
                  />
                ))}
              </div>
              {fill ? thumb : null}
            </div>
          );
        }
        const item = g.item;
        if (item.type === "message") {
          return (
            <div key={item.id} className="space-y-3">
              {item.content.map((part, idx) =>
                part.type === "output_text" ? (
                  <div key={idx} className="prose-agent">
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
      {working ? <ImageCount output={snapshot.output} /> : null}
      {working && since !== null ? (
        <StatusLine label={running ? null : workingLabel(snapshot)} since={since} timed={!making} />
      ) : null}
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
    <p className="text-[15px] text-muted-foreground">
      {ready} {ready === 1 ? "image" : "images"} ready{making ? `, ${making} in progress` : ""}
    </p>
  );
}

function workingLabel(snapshot: AgentResponseView): string {
  if (snapshot.fal.phase === "cancelling") return "Stopping…";
  if (snapshot.fal.phase === "queued" || snapshot.status === "queued") return "Starting…";
  return activityLabel(snapshot.fal.activities?.findLast((a) => a.status === "running"));
}

/**
 * Never a silent wait: what's happening and for how long. No label when a step above already
 * says it, and no time when a picture being made shows it.
 */
export function StatusLine({ label, since, timed = true }: { label: string | null; since: number; timed?: boolean }) {
  const s = useElapsed(since);
  const slow = s >= 45;
  if (!label && !slow && !(timed && s >= 2)) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 text-muted-foreground">
      {label ? (
        <>
          <Tiles />
          <span role="status">{label}</span>
        </>
      ) : null}
      {timed && s >= 2 ? <span className="text-[15px] tabular-nums">{formatElapsed(s)}</span> : null}
      {slow ? <span className="text-[15px]">Taking longer than usual. You can wait or press Stop.</span> : null}
    </div>
  );
}
