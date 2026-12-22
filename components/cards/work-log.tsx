"use client";

import { Atom, Check, ChevronRight, Copy } from "lucide-react";
import { useState } from "react";
import type { AgentActivity, AgentBlock, AgentOperation } from "@/lib/agent/types";
import { workedMs } from "@/lib/agent/view";
import { Button, cn } from "../ui";
import { BlockView } from "./plan-steps";
import { StepRow } from "./step-row";

function seconds(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${Math.floor(s % 60)}s`;
}

/**
 * What the agent did. While it works, its plan and steps are in view; once done they fold away.
 * Opening it adds every tool call, with the raw result of each one.
 */
export function WorkLog({
  activities,
  plans,
  ops,
  live,
  done,
}: {
  activities: AgentActivity[];
  plans: AgentBlock[];
  ops: AgentOperation[];
  live: boolean;
  /** Nothing more will happen. Until then a plan stays in view, also while a question waits. */
  done: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (activities.length + plans.length + ops.length === 0) return null;
  const worked = workedMs(activities);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-my-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md text-muted-foreground transition hover:text-foreground"
      >
        {live ? "Working" : worked > 0 ? `Worked for ${seconds(worked)}` : "Steps"}
        <ChevronRight className={cn("h-4 w-4 transition-transform", open && "rotate-90")} />
      </button>
      {open || !done ? plans.map((p) => <BlockView key={p.id} block={p} />) : null}
      {(open || live) && ops.length > 0 ? (
        <ol>
          {ops.map((op) => (
            <StepRow key={op.id} op={op} />
          ))}
        </ol>
      ) : null}
      {open && activities.length > 0 ? (
        <ul className={cn(ops.length > 0 && "mt-2 border-t pt-2")}>
          {activities.map((a) => (
            <ActivityRow key={a.id} activity={a} live={live} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ActivityRow({ activity, live }: { activity: AgentActivity; live: boolean }) {
  const [open, setOpen] = useState(false);
  const running = live && activity.status === "running";
  const text = resultText(activity);
  return (
    <li>
      <div className="flex min-h-11 flex-wrap items-center gap-x-2.5 text-[15px]">
        <Atom className={cn("h-4 w-4 shrink-0 text-muted-foreground", running && "animate-pulse text-foreground")} />
        <span>{activity.label}</span>
        {activity.duration_ms !== undefined ? (
          <span className="tabular-nums text-muted-foreground">{seconds(activity.duration_ms)}</span>
        ) : null}
        {text ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-surface px-3.5 font-medium transition hover:bg-surface-2"
          >
            Output
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
          </button>
        ) : null}
      </div>
      {open && text ? <Result text={text} /> : null}
    </li>
  );
}

/** Some tools return JSON as an object and some as a string; show both the same way. */
function resultText(activity: AgentActivity): string | null {
  if (activity.kind === "reasoning") return activity.content || null;
  let value = activity.output;
  if (value === undefined || value === null) return null;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return value as string;
    }
  }
  return JSON.stringify(value, null, 2);
}

function Result({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const lines = text.split("\n").length;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return; // The browser refused; leave the icon as it was.
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="mt-1 mb-2 max-w-xl overflow-hidden rounded-[18px] bg-panel">
      <div className="flex items-center gap-2.5 pr-1 pl-4 text-[15px]">
        <span className="font-semibold">Result</span>
        <span className="text-muted-foreground">
          {lines} {lines === 1 ? "line" : "lines"}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto"
          aria-label={copied ? "Copied" : "Copy result"}
          onClick={copy}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
      <pre className="max-h-80 overflow-auto px-4 pb-4 font-mono text-sm leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
        <Highlighted text={text} />
      </pre>
    </div>
  );
}

// A key (a string followed by a colon), a string, or a bare value.
const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;

function Highlighted({ text }: { text: string }) {
  if (!/^[[{]/.test(text)) return text;
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(JSON_TOKEN)) {
    parts.push(text.slice(at, m.index));
    const [whole, string, colon] = m;
    parts.push(
      <span key={m.index} className={string && !colon ? undefined : "text-foreground"}>
        {string ?? whole}
      </span>,
      colon ?? "",
    );
    at = m.index + whole.length;
  }
  parts.push(text.slice(at));
  return parts;
}
