import type {
  AgentActivity,
  AgentAnswer,
  AgentArtifact,
  AgentFailure,
  AgentInputRequest,
  AgentMessage,
  AgentOperation,
  AgentOutputItem,
  AgentPlanBlock,
  AgentResponse,
} from "../types";

/** IDs shaped like the SDK's: a short type prefix plus a random suffix. */
export function mockId(prefix: string): string {
  return `${prefix}_mock${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

export function mockSpeed(): number {
  const raw = Number(process.env.MOCK_SPEED ?? "1");
  return Number.isFinite(raw) && raw >= 0 ? raw : 1;
}

export class CancelledError extends Error {
  constructor() {
    super("cancelled");
  }
}

type ToolOutput = Extract<AgentActivity, { kind: "tool" }>["output"];

/** A scripted scenario: an async function driving a response through the runtime. */
export type Scenario = (rt: ScenarioRuntime) => Promise<void>;

/**
 * Holds one mock response and advances it. Every change is a full new snapshot with a
 * higher fal.sequence_number, exactly like the live stream.
 */
export class ScenarioRuntime {
  response: AgentResponse;
  private readonly subscribers = new Set<(r: AgentResponse) => void>();
  private cancelled = false;
  private readonly abort = new AbortController();
  private pendingAsk:
    | { id: string; resolve: (a: AgentAnswer) => void; reject: (e: unknown) => void }
    | null = null;
  readonly answeredKeys = new Set<string>();

  constructor(
    conversationId: string,
    private readonly speed: number,
  ) {
    this.response = {
      id: mockId("resp"),
      status: "queued",
      output: [],
      error: null,
      usage: null,
      fal: {
        conversation_id: conversationId,
        phase: "queued",
        sequence_number: 1,
        pending_input_ids: [],
        final_artifact_ids: [],
      },
    };
  }

  // ---- subscription -------------------------------------------------------

  subscribe(fn: (r: AgentResponse) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  /** Applies a mutation to a copy, bumps the cursor and publishes the new snapshot. */
  update(mutate: (draft: AgentResponse) => void): void {
    const draft = structuredClone(this.response);
    mutate(draft);
    draft.fal.sequence_number = this.response.fal.sequence_number + 1;
    this.response = draft;
    for (const fn of this.subscribers) fn(draft);
  }

  // ---- script helpers -----------------------------------------------------

  /** Sleeps for ms × MOCK_SPEED; throws CancelledError if Stop is pressed meanwhile. */
  wait(ms: number): Promise<void> {
    if (this.cancelled) return Promise.reject(new CancelledError());
    const duration = ms * this.speed;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, duration);
      this.abort.signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new CancelledError());
        },
        { once: true },
      );
    });
  }

  begin(): void {
    this.update((r) => {
      r.status = "in_progress";
      r.fal.phase = "running";
    });
  }

  push(item: AgentOutputItem): void {
    this.update((r) => {
      r.output.push(item);
    });
  }

  patch<T extends AgentOutputItem>(id: string, change: (item: T) => void): void {
    this.update((r) => {
      const item = r.output.find((i) => i.id === id) as T | undefined;
      if (item) change(item);
    });
  }

  /** Records a tool call the way the live agent does: running first, then its result. */
  async tool(name: string, label: string, ms: number, output: ToolOutput): Promise<void> {
    const id = mockId("call");
    const started = Date.now();
    this.update((r) => {
      (r.fal.activities ??= []).push({
        id,
        turn_id: r.id,
        label,
        status: "running",
        started_at: started,
        kind: "tool",
        node: "tools",
        name,
        arguments: {},
      });
    });
    await this.wait(ms);
    this.update((r) => {
      const call = r.fal.activities?.find((a) => a.id === id);
      if (call?.kind !== "tool") return;
      const ended = Date.now();
      Object.assign(call, { status: "completed", ended_at: ended, duration_ms: ended - started, output });
    });
  }

  /** Pauses the script on an input request until answer() is called. */
  ask(request: AgentInputRequest): Promise<AgentAnswer> {
    this.update((r) => {
      r.output.push(request);
      r.fal.pending_input_ids = [request.id];
      r.fal.phase = "waiting_for_input";
    });
    return new Promise((resolve, reject) => {
      this.pendingAsk = { id: request.id, resolve, reject };
    });
  }

  finish(opts: { finalArtifactIds: string[]; costUsd: number }): void {
    this.update((r) => {
      r.status = "completed";
      r.fal.phase = "finished";
      r.fal.final_artifact_ids = opts.finalArtifactIds;
      r.usage = { cost: { currency: "USD", settled: opts.costUsd } };
    });
  }

  fail(error: AgentFailure, costUsd: number): void {
    this.update((r) => {
      r.status = "failed";
      r.fal.phase = "finished";
      r.error = error;
      r.fal.final_artifact_ids = r.output
        .filter((i) => i.type === "fal.artifact")
        .map((i) => i.id);
      r.usage = { cost: { currency: "USD", settled: costUsd } };
    });
  }

  // ---- gateway-facing controls --------------------------------------------

  get waitingFor(): string | null {
    return this.pendingAsk?.id ?? null;
  }

  answer(inputRequestId: string, answer: AgentAnswer): void {
    const ask = this.pendingAsk;
    if (!ask || ask.id !== inputRequestId) {
      throw new MockInputError("This question is no longer open.");
    }
    this.pendingAsk = null;
    this.update((r) => {
      const req = r.output.find((i) => i.id === inputRequestId) as AgentInputRequest;
      req.status =
        answer.kind === "approval" && answer.decision === "reject" ? "rejected" : "answered";
      r.fal.pending_input_ids = [];
      r.fal.phase = "running";
    });
    ask.resolve(answer);
  }

  /** Stop: phase cancelling first, then status cancelled, like the live API. */
  async cancel(): Promise<void> {
    if (this.cancelled || isDone(this.response)) return;
    this.cancelled = true;
    this.abort.abort();
    this.pendingAsk?.reject(new CancelledError());
    this.pendingAsk = null;
    this.update((r) => {
      r.fal.phase = "cancelling";
    });
    await new Promise((res) => setTimeout(res, 500 * this.speed));
    this.update((r) => {
      r.status = "cancelled";
      r.fal.phase = "finished";
      r.fal.pending_input_ids = [];
      for (const item of r.output) {
        if (item.type === "fal.operation" && (item.status === "in_progress" || item.status === "queued")) {
          item.status = "cancelled";
        }
        if (item.type === "fal.input_request" && item.status === "pending") {
          item.status = "cancelled";
        }
        if (item.type === "message" && item.status === "in_progress") {
          item.status = "incomplete";
        }
      }
    });
  }

  async run(scenario: Scenario): Promise<void> {
    try {
      await scenario(this);
    } catch (err) {
      if (err instanceof CancelledError) return;
      this.fail({ code: "mock_error", message: String(err) }, 0);
    }
  }
}

export class MockInputError extends Error {}
export class MockNotFoundError extends Error {}

function isDone(r: AgentResponse) {
  return ["completed", "incomplete", "failed", "cancelled"].includes(r.status);
}

// ---- output item builders -------------------------------------------------

export function textMessage(text: string): AgentMessage {
  return {
    id: mockId("msg"),
    type: "message",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text, annotations: [] }],
  };
}

export function planMessage(title: string, steps: string[]): AgentMessage {
  const block: AgentPlanBlock = {
    type: "fal.block",
    id: mockId("blk"),
    kind: "plan",
    revision: 1,
    fallback_text: `${title}\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`,
    data: {
      title,
      steps: steps.map((label) => ({ id: mockId("step"), label })),
    },
  };
  return {
    id: mockId("msg"),
    type: "message",
    role: "assistant",
    status: "completed",
    // AgentPlanBlock narrows AgentBlock's `data`; the message content union holds AgentBlock.
    content: [block as unknown as AgentMessage["content"][number]],
  };
}

export function operation(
  kind: string,
  name: string,
  progressTotal?: number,
): AgentOperation {
  return {
    id: mockId("op"),
    type: "fal.operation",
    kind,
    name,
    status: "in_progress",
    artifact_ids: [],
    error: null,
    ...(progressTotal !== undefined ? { progress: { completed: 0, total: progressTotal } } : {}),
  };
}

export function mediaArtifact(
  mediaType: "image" | "video",
  url: string,
  producedBy: string,
  metadata: AgentArtifact["metadata"] = {},
): AgentArtifact {
  return {
    id: mockId("art"),
    type: "fal.artifact",
    kind: "media",
    media_type: mediaType,
    revision: 1,
    produced_by: producedBy,
    files: [
      {
        role: "primary",
        url,
        mime_type: mediaType === "image" ? "image/jpeg" : "video/mp4",
      },
    ],
    metadata,
  };
}
