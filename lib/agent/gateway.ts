import "server-only";
import type {
  AgentAnswer,
  AgentMode,
  AgentRequest,
  AgentResponseView,
  RefMode,
} from "./types";
import type { Shape } from "../shapes";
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

  /** Live: a free read that is only false if fal refuses the key. Mock: true. */
  keyWorks(): Promise<boolean>;
}

/** Where a message falls in its chat, so the agent can tell an edit from a new image. */
export interface TurnContext {
  /** The chat already holds images this message could be about. */
  hasEarlierImages: boolean;
  /** Set when the user picked earlier results for this message. */
  refMode: RefMode | null;
  /** The shape the user picked, or null to go by the description. */
  shape: Shape | null;
  /** The user asked for another version of a message they already sent. */
  again: boolean;
  /** A visitor's free photo, so one image whatever they ask for. */
  onlyOne: boolean;
}

export interface GenerationCosts {
  /** Nano-USD by request id. A request is missing until fal has priced it. */
  byRequest: Record<string, number>;
  /** True while fal is still working out prices. */
  settling: boolean;
}

/** What the settings ask for. */
function configuredMode(): AgentMode {
  const mode = process.env.AGENT_MODE ?? "auto";
  if (mode === "live") return "live";
  if (mode === "mock") return "mock";
  return process.env.FAL_KEY ? "live" : "mock";
}

/** The key fal stopped accepting. Kept with the key itself, so putting in a new one is enough to undo it. */
const globalForPause = globalThis as unknown as { __refusedKey?: string };

export const isLivePaused = () => !!process.env.FAL_KEY && globalForPause.__refusedKey === process.env.FAL_KEY;

/** Moves everyone to sample pictures. Kept in memory, so a restart tries the key again. */
export function pauseLive(reason: string): void {
  if (isLivePaused() || !process.env.FAL_KEY) return;
  globalForPause.__refusedKey = process.env.FAL_KEY;
  console.warn(
    `[fal] The key has stopped working (${reason}). New chats now show sample pictures. ` +
      "To make real ones again, put in a new key or add credits, then restart.",
  );
}

/** The engine for the next new chat, the same for everyone. */
export function modeFor(): AgentMode {
  return isLivePaused() ? "mock" : configuredMode();
}

/** Whether runs made by this engine can be followed or changed right now. */
export function canReach(mode: AgentMode): boolean {
  return mode === "mock" || configuredMode() === "live";
}

// One of each per server process. Kept on globalThis so dev hot reloads don't
// drop in-flight mock runs.
const globalForGateway = globalThis as unknown as { __gateways?: Partial<Record<AgentMode, AgentGateway>> };

/** A chat stays with the engine that made it, so both can be in use at once. */
export function getGateway(mode: AgentMode): AgentGateway {
  const gateways = (globalForGateway.__gateways ??= {});
  return (gateways[mode] ??= mode === "live" ? new LiveAgent() : new MockAgent());
}
