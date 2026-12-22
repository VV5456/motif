"use client";

import { Check, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import type { AgentAnswer, AgentInputRequest, AgentQuestion } from "@/lib/agent/types";
import { Button, cn } from "../ui";

type Clarification = Extract<AgentInputRequest, { kind: "clarification" }>;

/**
 * Agent questions as clicks: option buttons first, an "Other" box only when allowed.
 * A single single-choice question with no free text sends on click.
 */
export function QuestionCard({
  request,
  pending,
  error,
  onAnswer,
}: {
  request: Clarification;
  pending: boolean;
  error: string | null;
  onAnswer: (answer: AgentAnswer) => void;
}) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const open = request.status === "pending";

  const chosen = (q: AgentQuestion): string => {
    const labels = q.options.filter((o) => selected[q.id]?.includes(o.id)).map((o) => o.label);
    const typed = text[q.id]?.trim();
    return [...labels, ...(typed ? [typed] : [])].join(", ") || q.text;
  };

  if (!open) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Check className="h-4 w-4 text-success" />
        {request.status === "answered" ? "Answered: " : "Question closed: "}
        {/* fal doesn't send answers back, so they show only until the page reloads. */}
        <span className="min-w-0">{request.questions.map(chosen).join(", ")}</span>
      </div>
    );
  }

  const oneClick =
    request.questions.length === 1 &&
    !request.questions[0].multiple &&
    !request.questions[0].allow_text;

  const toggle = (q: AgentQuestion, optionId: string) => {
    const cur = selected[q.id] ?? [];
    const next = q.multiple
      ? cur.includes(optionId)
        ? cur.filter((x) => x !== optionId)
        : [...cur, optionId]
      : [optionId];
    setSelected({ ...selected, [q.id]: next });
    if (oneClick) submit({ ...selected, [q.id]: next });
  };

  const answeredAll = request.questions.every(
    (q) => (selected[q.id]?.length ?? 0) > 0 || (text[q.id]?.trim().length ?? 0) > 0,
  );

  const submit = (sel = selected) =>
    onAnswer({
      kind: "answers",
      answers: request.questions.map((q) => ({
        question_id: q.id,
        selected_option_ids: sel[q.id] ?? [],
        ...(text[q.id]?.trim() ? { text: text[q.id].trim() } : {}),
      })),
    });

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <div className="mb-3 flex items-start gap-2">
        <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
        <p className="text-sm font-medium">{request.prompt}</p>
      </div>
      <div className="space-y-4">
        {request.questions.map((q) => (
          <fieldset key={q.id} disabled={pending}>
            <legend className="mb-2 text-sm text-muted-foreground">
              {q.text}
              {q.multiple ? <span className="ml-1 text-xs">(pick any)</span> : null}
            </legend>
            <div className="flex flex-wrap gap-2">
              {q.options.map((o) => {
                const on = selected[q.id]?.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => toggle(q, o.id)}
                    aria-pressed={on}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-sm transition cursor-pointer disabled:cursor-default disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-surface-2/50 hover:border-muted-foreground/60",
                    )}
                  >
                    <span className="font-medium">{o.label}</span>
                    {o.description ? (
                      <span className={cn("block text-xs", on ? "opacity-80" : "text-muted-foreground")}>
                        {o.description}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {q.allow_text ? (
              <input
                value={text[q.id] ?? ""}
                onChange={(e) => setText({ ...text, [q.id]: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && answeredAll) submit();
                }}
                placeholder="Other: type your own"
                aria-label={`Your own answer: ${q.text}`}
                className="mt-2 h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-accent sm:w-72"
              />
            ) : null}
          </fieldset>
        ))}
      </div>
      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      {!oneClick ? (
        <div className="mt-4 flex items-center gap-3">
          <Button variant="primary" loading={pending} disabled={!answeredAll} onClick={() => submit()}>
            Continue
          </Button>
          {!answeredAll ? (
            <span className="text-xs text-muted-foreground">Answer each question to continue</span>
          ) : null}
        </div>
      ) : pending ? (
        <p className="mt-3 text-sm text-muted-foreground">Sending your answer…</p>
      ) : null}
    </div>
  );
}
