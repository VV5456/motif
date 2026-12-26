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
  private client?: { key: string; fal: FalClient };

  /** Made on first use, so a missing key is an error on the message and not a broken app. */
  private get fal(): FalClient {
    const key = process.env.FAL_KEY;
    if (!key) throw Object.assign(new Error("AGENT_MODE=live needs FAL_KEY"), { name: "MissingKeyError" });
    if (this.client?.key !== key) this.client = { key, fal: createFalClient({ credentials: key }) };
    return this.client.fal;
  }

  async start(req: AgentRequest, opts: { idempotencyKey: string } & TurnContext) {
    const request: AgentRequest = {
      ...withPreferences(req, opts),
      fal: {
        on_ambiguity: "ask",
        ...(opts.shape ? { generation_settings_overrides: { preferences: { aspect_ratio: opts.shape } } } : {}),
        ...req.fal,
      },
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

  async keyWorks() {
    try {
      await this.fal.agent.conversations.list({ limit: 1 });
      return true;
    } catch (err) {
      const status = (err as { status?: number }).status;
      return status !== 401 && status !== 403;
    }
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
