"use client";

import { Atom, Check, ChevronDown, Copy } from "lucide-react";
import { useState } from "react";
import type { AgentActivity } from "@/lib/agent/types";
import { workedMs } from "@/lib/agent/view";
import { cn } from "../ui";

const focusRing = "rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function seconds(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${Math.floor(s % 60)}s`;
}

/** What the agent did, tool by tool, with the raw result of each one. */
export function WorkLog({ activities, live }: { activities: AgentActivity[]; live: boolean }) {
  const [open, setOpen] = useState(true);
  if (activities.length === 0) return null;
  const worked = workedMs(activities);
  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground",
          focusRing,
        )}
      >
        {live ? "Working" : worked > 0 ? `Worked for ${seconds(worked)}` : "Steps"}
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !open && "-rotate-90")} />
      </button>
      {open ? (
        <div className="space-y-2">
          {activities.map((a) => (
            <ActivityRow key={a.id} activity={a} live={live} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ActivityRow({ activity, live }: { activity: AgentActivity; live: boolean }) {
  const [open, setOpen] = useState(false);
  const running = live && activity.status === "running";
  const text = resultText(activity);
  return (
    <div>
      <div className="flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
        <Atom className={cn("h-4 w-4 shrink-0 text-muted-foreground", running && "animate-pulse text-accent")} />
        <span>{activity.label}</span>
        {activity.duration_ms !== undefined ? (
          <span className="tabular-nums text-muted-foreground">{seconds(activity.duration_ms)}</span>
        ) : null}
        {text ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 bg-surface-2 px-2 py-1 text-xs font-medium transition hover:bg-border/70",
              focusRing,
            )}
          >
            Output
            <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
          </button>
        ) : null}
      </div>
      {open && text ? <Result text={text} /> : null}
    </div>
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
    <div className="mt-1.5 overflow-hidden rounded-lg border border-border bg-surface font-mono text-xs">
      <div className="flex items-center gap-2.5 border-b border-border bg-surface-2 px-3 py-1.5">
        <span className="font-medium">Result</span>
        <span className="text-muted-foreground">
          {lines} {lines === 1 ? "line" : "lines"}
        </span>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy result"}
          onClick={copy}
          className={cn("ml-auto cursor-pointer p-0.5 text-muted-foreground transition hover:text-foreground", focusRing)}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words px-3 py-2 leading-relaxed">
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
      <span key={m.index} className={colon ? "text-danger" : string ? "text-success" : "text-accent"}>
        {string ?? whole}
      </span>,
      colon ?? "",
    );
    at = m.index + whole.length;
  }
  parts.push(text.slice(at));
  return parts;
}
