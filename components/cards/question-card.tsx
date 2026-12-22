"use client";

import { Check } from "lucide-react";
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
      <div className="flex items-start gap-2 text-muted-foreground">
        <Check className="mt-1 h-4 w-4 shrink-0" />
        <p className="min-w-0">
          {request.status === "answered" ? "Answered: " : "Question closed: "}
          {/* fal doesn't send answers back, so they show only until the page reloads. */}
          {request.questions.map(chosen).join(", ")}
        </p>
      </div>
    );
  }

  const oneClick = request.questions.length === 1 && !request.questions[0].multiple && !request.questions[0].allow_text;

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
    <div className="flex flex-col items-start gap-8">
      <p>{request.prompt}</p>
      {request.questions.map((q) => (
        <fieldset key={q.id} disabled={pending} className="min-w-0">
          <legend className="pb-3.5 text-2xl leading-tight font-medium tracking-tight text-balance">
            {q.text}
            {q.multiple ? (
              <span className="ml-2 text-[17px] tracking-normal text-muted-foreground">Pick any</span>
            ) : null}
          </legend>
          <div className="flex flex-wrap gap-2">
            {q.options.map((o) => {
              const on = !!selected[q.id]?.includes(o.id);
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => toggle(q, o.id)}
                  aria-pressed={on}
                  className={cn(
                    "min-h-[52px] cursor-pointer rounded-[26px] px-5 py-2 text-left leading-tight font-medium transition disabled:cursor-default disabled:opacity-60",
                    on ? "bg-foreground text-background" : "bg-surface hover:bg-surface-2",
                  )}
                >
                  {o.label}
                  {o.description ? (
                    <span className="block text-[15px] leading-snug font-normal opacity-80">{o.description}</span>
                  ) : null}
                </button>
              );
            })}
            {q.allow_text ? (
              <input
                value={text[q.id] ?? ""}
                onChange={(e) => setText({ ...text, [q.id]: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && answeredAll) submit();
                }}
                placeholder="Or type your own"
                aria-label={`Your own answer: ${q.text}`}
                className="h-[52px] w-52 max-w-full rounded-[26px] bg-surface px-5 placeholder:text-muted-foreground"
              />
            ) : null}
          </div>
        </fieldset>
      ))}
      {error ? <p className="text-danger">{error}</p> : null}
      {!oneClick ? (
        <Button
          size="lg"
          variant="primary"
          loading={pending}
          disabled={!answeredAll}
          title={answeredAll ? undefined : "Answer each question to continue"}
          onClick={() => submit()}
        >
          Continue
        </Button>
      ) : pending ? (
        <p className="text-muted-foreground">Sending your answer…</p>
      ) : null}
    </div>
  );
}
