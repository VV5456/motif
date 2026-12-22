"use client";

import { Ban, Check, CircleAlert } from "lucide-react";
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
export function stepLabel(op: AgentOperation): string {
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
  const running = op.status === "in_progress" || op.status === "queued";
  const progressText = p?.message ?? (p?.total ? `${p.completed} of ${p.total}` : p ? `${p.completed} done` : null);
  return (
    <li className="flex items-start gap-2.5 py-1">
      <StatusIcon status={op.status} />
      <div className="min-w-0 flex-1">
        <span
          className={cn(running ? "text-foreground" : "text-muted-foreground", op.status === "failed" && "text-danger")}
        >
          {stepLabel(op)}
        </span>
        {running && progressText ? (
          <span className="ml-2.5 text-[15px] tabular-nums text-muted-foreground">{progressText}</span>
        ) : null}
        {op.status === "failed" && op.error ? <p className="text-[15px] text-danger">{op.error.message}</p> : null}
      </div>
    </li>
  );
}

function StatusIcon({ status }: { status: AgentOperation["status"] }) {
  const base = "mt-1 h-4 w-4 shrink-0";
  switch (status) {
    case "completed":
      return <Check className={cn(base, "text-muted-foreground")} aria-label="Done" />;
    case "failed":
      return <CircleAlert className={cn(base, "text-danger")} aria-label="Failed" />;
    case "cancelled":
      return <Ban className={cn(base, "text-muted-foreground")} aria-label="Stopped" />;
    default:
      return (
        <span role="img" aria-label="Working" className={cn(base, "flex items-center justify-center")}>
          <span className="tile h-2.5 w-2.5 rounded-[3px] bg-foreground" />
        </span>
      );
  }
}
