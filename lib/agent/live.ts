import "server-only";
import { createFalClient, type FalClient } from "@fal-ai/client";
import type { AgentGateway, GenerationCosts, TurnContext } from "./gateway";
import { withPreferences } from "./preferences";
import type { AgentAnswer, AgentRequest, AgentResponseView } from "./types";
import { toView } from "./view";

/**
 * Thin wrapper over the fal Agent SDK. Each gateway method is one SDK call.
 * Snapshots are re-derived with toView so they serialize cleanly (the SDK's view
 * getters are non-enumerable and vanish in JSON).
 */
export class LiveAgent implements AgentGateway {
  readonly mode = "live" as const;
  private client?: FalClient;

  /** Made on first use, so a missing key is an error on the message and not a broken app. */
  private get fal(): FalClient {
    if (this.client) return this.client;
    const key = process.env.FAL_KEY;
    if (!key) throw Object.assign(new Error("AGENT_MODE=live needs FAL_KEY"), { name: "MissingKeyError" });
    return (this.client = createFalClient({ credentials: key }));
  }

  async start(req: AgentRequest, opts: { idempotencyKey: string } & TurnContext) {
    const request: AgentRequest = {
      ...withPreferences(req, opts),
      fal: { on_ambiguity: "ask", ...req.fal },
    };
    return toView(
      await this.fal.agent.responses.create(request, { idempotencyKey: opts.idempotencyKey }),
    );
  }

  async *stream(responseId: string, signal?: AbortSignal): AsyncIterable<AgentResponseView> {
    for await (const snapshot of this.fal.agent.responses.stream(responseId, { signal })) {
      yield toView(snapshot);
    }
  }

  async answer(
    responseId: string,
    inputRequestId: string,
    answer: AgentAnswer,
    opts: { idempotencyKey: string },
  ) {
    return toView(
      await this.fal.agent.responses.answer(
        responseId,
        { input_request_id: inputRequestId, answer },
        { idempotencyKey: opts.idempotencyKey },
      ),
    );
  }

  async cancel(responseId: string) {
    return toView(await this.fal.agent.responses.cancel(responseId));
  }

  async uploadPublic(file: Blob) {
    return this.fal.storage.upload(file);
  }

  async generationCosts(falConversationId: string): Promise<GenerationCosts | null> {
    try {
      // fal returns these two fields, but the alpha SDK's type doesn't list them yet.
      const summary = (await this.fal.agent.conversations.generationSummary(falConversationId)) as {
        costsByRequestId?: Record<string, number>;
        pricingSettling?: boolean;
      };
      return { byRequest: summary.costsByRequestId ?? {}, settling: summary.pricingSettling ?? false };
    } catch {
      return null;
    }
  }
}
