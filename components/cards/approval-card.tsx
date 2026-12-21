"use client";

import { CircleDollarSign, ShieldCheck, X } from "lucide-react";
import type { AgentAnswer, AgentInputRequest } from "@/lib/agent/types";
import { Button, formatUsd } from "../ui";

type Approval = Extract<AgentInputRequest, { kind: "approval" }>;

/** Ask before spending: what will run, its estimated cost, then Approve or Reject. */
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
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {approved ? (
          <ShieldCheck className="h-4 w-4 text-success" />
        ) : (
          <X className="h-4 w-4" />
        )}
        {approved ? "Approved" : request.status === "rejected" ? "Rejected" : "Closed"}
        {estimatedUsd !== null && approved ? ` · est. ${formatUsd(estimatedUsd)}` : null}
      </div>
    );
  }

  const can = (a: "approve" | "reject") => request.accepted_answers.includes(a);
  return (
    <div className="rounded-2xl border border-accent/40 bg-accent-soft/40 p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <CircleDollarSign className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Approve before I start?</p>
          <p className="mt-1 text-sm text-muted-foreground">{request.prompt}</p>
          {estimatedUsd !== null ? (
            <p className="mt-2 text-sm">
              Estimated cost: <span className="font-semibold tabular-nums">{formatUsd(estimatedUsd)}</span>
              {demo ? <span className="text-muted-foreground"> · demo, nothing is charged</span> : null}
            </p>
          ) : null}
        </div>
      </div>
      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      <div className="mt-4 flex gap-2">
        {can("approve") ? (
          <Button
            variant="primary"
            loading={pending}
            onClick={() => onAnswer({ kind: "approval", decision: "approve" })}
          >
            Approve
          </Button>
        ) : null}
        {can("reject") ? (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => onAnswer({ kind: "approval", decision: "reject" })}
          >
            Reject
          </Button>
        ) : null}
      </div>
    </div>
  );
}
