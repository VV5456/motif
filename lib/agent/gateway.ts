import "server-only";
import type {
  AgentAnswer,
  AgentMode,
  AgentRequest,
  AgentResponseView,
  RefMode,
} from "./types";
import { LiveAgent } from "./live";
import { MockAgent } from "./mock";

/**
 * The one interface the API routes use (HLD principle 1). It mirrors the four SDK calls,
 * plus the two server-side fal helpers the app needs: storage upload and the billed-cost summary.
 */
export interface AgentGateway {
  readonly mode: AgentMode;

  /** Submit a turn. Returns quickly with the initial snapshot and its id. */
  start(req: AgentRequest, opts: { idempotencyKey: string } & TurnContext): Promise<AgentResponseView>;

  /** Full snapshots, current one first, until the response stops or waits for input. */
  stream(responseId: string, signal?: AbortSignal): AsyncIterable<AgentResponseView>;

  /** Answer a pending question or approval, then stream again. */
  answer(
    responseId: string,
    inputRequestId: string,
    answer: AgentAnswer,
    opts: { idempotencyKey: string },
  ): Promise<AgentResponseView>;

  cancel(responseId: string): Promise<AgentResponseView>;

  /** Live: upload to fal storage and return a public URL. Mock: null (nothing leaves the machine). */
  uploadPublic(file: Blob): Promise<string | null>;

  /** Live: what fal has billed so far for each generation in a conversation. Mock: null. */
  generationCosts(falConversationId: string): Promise<GenerationCosts | null>;
}

/** Where a message falls in its chat, so the agent can tell an edit from a new image. */
export interface TurnContext {
  /** The chat already holds images this message could be about. */
  hasEarlierImages: boolean;
  /** Set when the user picked earlier results for this message. */
  refMode: RefMode | null;
  /** The user asked for another version of a message they already sent. */
  again: boolean;
}

export interface GenerationCosts {
  /** Nano-USD by request id. A request is missing until fal has priced it. */
  byRequest: Record<string, number>;
  /** True while fal is still working out prices. */
  settling: boolean;
}

export function resolveMode(): AgentMode {
  const mode = process.env.AGENT_MODE ?? "auto";
  if (mode === "live") return "live";
  if (mode === "mock") return "mock";
  return process.env.FAL_KEY ? "live" : "mock";
}

// One gateway per server process. Kept on globalThis so dev hot reloads don't
// drop in-flight mock runs.
const globalForGateway = globalThis as unknown as { __agentGateway?: AgentGateway };

export function getGateway(): AgentGateway {
  if (!globalForGateway.__agentGateway) {
    globalForGateway.__agentGateway =
      resolveMode() === "live" ? new LiveAgent() : new MockAgent();
  }
  return globalForGateway.__agentGateway;
}
