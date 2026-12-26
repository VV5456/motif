import type { AgentGateway, TurnContext } from "../gateway";
import type { AgentAnswer, AgentRequest, AgentResponse, AgentResponseView } from "../types";
import { isStopped, toView } from "../view";
import { describeRequest, routeScenario } from "./router";
import { MockNotFoundError, ScenarioRuntime, mockId, mockSpeed } from "./runtime";

/**
 * Plays scripted scenarios in memory with realistic delays. It never loads the SDK,
 * but every snapshot is typed as the SDK's AgentResponse, so shape drift fails to compile.
 * State is lost when the server restarts; the repository marks such turns interrupted.
 */
export class MockAgent implements AgentGateway {
  readonly mode = "mock" as const;
  private readonly runs = new Map<string, ScenarioRuntime>();
  private readonly byIdempotencyKey = new Map<string, string>();
  /** conversation + text pairs that already failed once, so Retry succeeds. */
  private readonly failedOnce = new Set<string>();

  async start(
    req: AgentRequest,
    opts: { idempotencyKey: string } & TurnContext,
  ): Promise<AgentResponseView> {
    const existing = this.byIdempotencyKey.get(opts.idempotencyKey);
    if (existing) return toView(this.get(existing).response);

    const conversationId = req.conversation ?? mockId("conv");
    const { text } = describeRequest(req);
    const failKey = `${conversationId}::${text.toLowerCase()}`;
    const { name, scenario } = routeScenario(req, {
      retryOfFailure: this.failedOnce.has(failKey),
      hasEarlierImages: opts.hasEarlierImages,
      refMode: opts.refMode,
      shape: opts.shape,
      again: opts.again,
      onlyOne: opts.onlyOne,
    });
    if (name === "fail") this.failedOnce.add(failKey);

    const rt = new ScenarioRuntime(conversationId, mockSpeed());
    this.runs.set(rt.response.id, rt);
    this.byIdempotencyKey.set(opts.idempotencyKey, rt.response.id);
    const initial = toView(rt.response);
    // Start on the next tick so the caller gets the queued snapshot first, like the live API.
    setTimeout(() => void rt.run(scenario), 0);
    return initial;
  }

  async *stream(responseId: string, signal?: AbortSignal): AsyncIterable<AgentResponseView> {
    const rt = this.get(responseId);
    const queue: AgentResponse[] = [];
    let wake: (() => void) | null = null;
    // Subscribe before reading the current snapshot so nothing slips between the two.
    const unsubscribe = rt.subscribe((r) => {
      queue.push(r);
      wake?.();
    });
    const onAbort = () => wake?.();
    signal?.addEventListener("abort", onAbort);
    try {
      let current = rt.response;
      yield toView(current);
      while (!isStopped(current) && !signal?.aborted) {
        const next = queue.shift();
        if (!next) {
          await new Promise<void>((resolve) => (wake = resolve));
          wake = null;
          continue;
        }
        if (next.fal.sequence_number <= current.fal.sequence_number) continue;
        current = next;
        yield toView(current);
      }
    } finally {
      unsubscribe();
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async answer(
    responseId: string,
    inputRequestId: string,
    answer: AgentAnswer,
    opts: { idempotencyKey: string },
  ): Promise<AgentResponseView> {
    const rt = this.get(responseId);
    if (rt.answeredKeys.has(opts.idempotencyKey)) return toView(rt.response);
    rt.answer(inputRequestId, answer);
    rt.answeredKeys.add(opts.idempotencyKey);
    return toView(rt.response);
  }

  async cancel(responseId: string): Promise<AgentResponseView> {
    const rt = this.get(responseId);
    void rt.cancel();
    // Return the "cancelling" snapshot; the stream delivers the final "cancelled" one.
    await new Promise((r) => setTimeout(r, 0));
    return toView(rt.response);
  }

  async uploadPublic(): Promise<string | null> {
    return null;
  }

  async keyWorks(): Promise<boolean> {
    return true;
  }

  async generationCosts(): Promise<null> {
    return null;
  }

  has(responseId: string): boolean {
    return this.runs.has(responseId);
  }

  private get(responseId: string): ScenarioRuntime {
    const rt = this.runs.get(responseId);
    if (!rt) throw new MockNotFoundError(`Unknown mock response ${responseId}`);
    return rt;
  }
}
