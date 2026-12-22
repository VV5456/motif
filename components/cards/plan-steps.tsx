"use client";

import type { AgentBlock, AgentPlanBlock } from "@/lib/agent/types";

/** A plan block as numbered steps. Unknown block kinds fall back to their readable text. */
export function BlockView({ block }: { block: AgentBlock }) {
  if (block.kind !== "plan") {
    return <p className="whitespace-pre-wrap text-muted-foreground">{block.fallback_text}</p>;
  }
  const plan = block as unknown as AgentPlanBlock;
  const steps = plan.data?.steps ?? [];
  return (
    <div className="pb-2">
      <p className="font-medium text-foreground">{plan.data?.title || "Plan"}</p>
      <ol className="mt-1 list-decimal space-y-0.5 pl-6 text-muted-foreground">
        {steps.map((s) => (
          <li key={s.id}>
            {s.label}
            {s.detail ? `: ${s.detail}` : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
