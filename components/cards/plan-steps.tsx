"use client";

import { ListChecks } from "lucide-react";
import type { AgentBlock, AgentPlanBlock } from "@/lib/agent/types";

/** A plan block as numbered steps. Unknown block kinds fall back to their readable text. */
export function BlockView({ block }: { block: AgentBlock }) {
  if (block.kind !== "plan") {
    return <p className="whitespace-pre-wrap text-sm text-muted-foreground">{block.fallback_text}</p>;
  }
  const plan = block as unknown as AgentPlanBlock;
  const steps = plan.data?.steps ?? [];
  return (
    <div className="rounded-xl border border-border bg-surface/60 px-4 py-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <ListChecks className="h-3.5 w-3.5" />
        {plan.data?.title || "Plan"}
      </div>
      <ol className="space-y-1">
        {steps.map((s, i) => (
          <li key={s.id} className="flex gap-2.5 text-sm">
            <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[11px] tabular-nums text-muted-foreground">
              {i + 1}
            </span>
            <span>
              {s.label}
              {s.detail ? <span className="text-muted-foreground"> · {s.detail}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
