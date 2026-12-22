"use client";

import { Ban, Check, CircleAlert, Loader2 } from "lucide-react";
import type { AgentOperation } from "@/lib/agent/types";
import { cn } from "../ui";

/** The demo names steps while they run; finished ones read as done. */
const DONE: Record<string, string> = {
  Generating: "Generated",
  Editing: "Edited",
  Making: "Made",
  Understanding: "Understood",
  Looking: "Looked",
  Finding: "Found",
  Studying: "Studied",
  Breaking: "Broke",
};

/** fal names a generation step after its model ("fal-ai/flux/schnell"); say what it's doing instead. */
function stepLabel(op: AgentOperation): string {
  if (!/^[\w.-]+(\/[\w.-]+)+$/.test(op.name)) {
    return op.status === "completed" ? op.name.replace(/^\w+/, (verb) => DONE[verb] ?? verb) : op.name;
  }
  const edit = /edit|kontext/.test(op.name);
  if (op.status === "completed") return edit ? "Edited your image" : "Created your image";
  return edit ? "Editing your image" : "Creating your image";
}

/** One agent step: name, status icon, and progress such as "1 of 2" when known. */
export function StepRow({ op }: { op: AgentOperation }) {
  const p = op.progress;
  const pct = p?.total ? Math.min(100, Math.round((p.completed / p.total) * 100)) : null;
  const running = op.status === "in_progress" || op.status === "queued";
  const progressText =
    p?.message ?? (p?.total ? `${p.completed} of ${p.total}` : p ? `${p.completed} done` : null);

  return (
    <div className="flex items-start gap-2.5 py-1">
      <StatusIcon status={op.status} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span
            className={cn(
              "text-sm",
              running ? "text-foreground" : "text-muted-foreground",
              op.status === "failed" && "text-danger",
            )}
          >
            {stepLabel(op)}
          </span>
          {running && progressText ? (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{progressText}</span>
          ) : null}
        </div>
        {running && pct !== null ? (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
        ) : null}
        {op.status === "failed" && op.error ? (
          <p className="mt-0.5 text-xs text-danger/90">{op.error.message}</p>
        ) : null}
      </div>
    </div>
  );
}

function StatusIcon({ status }: { status: AgentOperation["status"] }) {
  const base = "mt-0.5 h-4 w-4 shrink-0";
  switch (status) {
    case "completed":
      return <Check className={cn(base, "text-success")} aria-label="Done" />;
    case "failed":
      return <CircleAlert className={cn(base, "text-danger")} aria-label="Failed" />;
    case "cancelled":
      return <Ban className={cn(base, "text-muted-foreground")} aria-label="Stopped" />;
    default:
      return <Loader2 className={cn(base, "animate-spin text-accent")} aria-label="Working" />;
  }
}
