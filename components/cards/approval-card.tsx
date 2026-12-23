"use client";

import { Check, X } from "lucide-react";
import type { AgentAnswer, AgentInputRequest } from "@/lib/agent/types";
import { Button, formatUsd } from "../ui";

type Approval = Extract<AgentInputRequest, { kind: "approval" }>;

/** Ask before spending: what will run, its estimated cost, then yes or no. */
export function ApprovalCard({
  request,
  estimatedUsd,
  demo,
  pending,
  error,
  onAnswer,
}: {
  request: Approval;
  estimatedUsd: number | null;
  demo: boolean;
  pending: boolean;
  error: string | null;
  onAnswer: (answer: AgentAnswer) => void;
}) {
  if (request.status !== "pending") {
    const approved = request.status === "answered";
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        {approved ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
        {approved ? "You said yes" : request.status === "rejected" ? "You said no" : "Closed"}
        {estimatedUsd !== null && approved ? `, about ${formatUsd(estimatedUsd)}` : null}
      </p>
    );
  }

  const can = (a: "approve" | "reject") => request.accepted_answers.includes(a);
  return (
    <div className="flex flex-col items-start gap-4 pt-1.5">
      <h3 className="text-[28px] leading-tight font-medium tracking-tight text-balance">
        {estimatedUsd !== null ? `Go ahead for about ${formatUsd(estimatedUsd)}?` : "Go ahead with this?"}
      </h3>
      <p className="text-pretty">
        {request.prompt}
        {demo ? " This is a sample, so nothing is charged." : " Nothing is made until you say yes."}
      </p>
      {error ? <p className="text-danger">{error}</p> : null}
      <div className="flex flex-wrap gap-2.5">
        {can("approve") ? (
          <Button
            size="lg"
            variant="primary"
            loading={pending}
            onClick={() => onAnswer({ kind: "approval", decision: "approve" })}
          >
            Yes, go ahead
          </Button>
        ) : null}
        {can("reject") ? (
          <Button size="lg" disabled={pending} onClick={() => onAnswer({ kind: "approval", decision: "reject" })}>
            No, don&apos;t
          </Button>
        ) : null}
      </div>
    </div>
  );
}
