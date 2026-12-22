"use client";

import { Loader2 } from "lucide-react";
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
import { MediaCard, OriginalThumb, type ResultActions } from "./cards/media-card";
import { BlockView } from "./cards/plan-steps";
import { QuestionCard } from "./cards/question-card";
import { StepRow } from "./cards/step-row";
import { WorkLog } from "./cards/work-log";

type Group =
  | { kind: "steps"; key: string; ops: AgentOperation[] }
  | { kind: "media"; key: string; artifacts: AgentArtifact[] }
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

/** Consecutive steps share one box and consecutive results share one grid. */
function group(output: AgentOutputItem[]): Group[] {
  const groups: Group[] = [];
  for (const item of output) {
    const last = groups[groups.length - 1];
    if (item.type === "fal.operation") {
      if (last?.kind === "steps") last.ops.push(item);
      else groups.push({ kind: "steps", key: item.id, ops: [item] });
    } else if (item.type === "fal.artifact" && artifactMedia(item)) {
      if (last?.kind === "media") last.artifacts.push(item);
      else groups.push({ kind: "media", key: item.id, artifacts: [item] });
    } else {
      groups.push({ kind: "item", key: item.id, item });
    }
  }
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
      {group(resultsByStep(snapshot.output)).map((g) => {
        if (g.kind === "steps") {
          return (
            <div key={g.key} className="rounded-xl border border-border bg-surface/60 px-3 py-1.5">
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
          const showOriginal = originals.length > 0;
          const cols = g.artifacts.length + (showOriginal ? 1 : 0);
          return (
            <div
              key={g.key}
              className={
                cols > 1
                  ? showOriginal
                    ? "grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3"
                    : "grid gap-3 sm:grid-cols-2"
                  : "max-w-xl"
              }
            >
              {showOriginal ? (
                <div className="space-y-3">
                  {originals.slice(0, 1).map((o) => (
                    <OriginalThumb key={o.src} src={o.src} kind={o.kind} />
                  ))}
                </div>
              ) : null}
              {showOriginal ? (
                <div className="space-y-3">
                  {g.artifacts.map((a) => (
                    <MediaCard key={a.id} artifact={a} actions={actions} disabled={busy} />
                  ))}
                </div>
              ) : (
                g.artifacts.map((a) => (
                  <MediaCard key={a.id} artifact={a} actions={actions} disabled={busy} />
                ))
              )}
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
      {live && !stopped && !running ? <WorkingLine snapshot={snapshot} /> : null}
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

/** Never a silent spinner: always a plain label for what's happening. */
function WorkingLine({ snapshot }: { snapshot: AgentResponseView }) {
  const activity = snapshot.fal.activities?.findLast((a) => a.status === "running");
  const label =
    snapshot.fal.phase === "cancelling"
      ? "Stopping…"
      : snapshot.fal.phase === "queued" || snapshot.status === "queued"
        ? "Starting…"
        : activityLabel(activity);
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-accent" />
      {label}
    </div>
  );
}
