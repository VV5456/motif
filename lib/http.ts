import "server-only";
import type { ApiErrorBody } from "./api-types";
import { MockInputError, MockNotFoundError } from "./agent/mock/runtime";

export function jsonError(message: string, status: number, code?: string) {
  return Response.json({ error: message, code } satisfies ApiErrorBody, { status });
}

/**
 * Turns SDK and mock errors into plain-language messages (PRD: errors say what happened
 * and what to do). AgentRequestError is duck-typed so mock mode never loads the SDK.
 */
export function agentErrorResponse(err: unknown) {
  if (err instanceof MockInputError) return jsonError(err.message, 409, "stale_input");
  if (err instanceof MockNotFoundError) {
    return jsonError("This run is no longer available. The server restarted. Retry to run it again.", 410, "interrupted");
  }
  const status = (err as { status?: number })?.status;
  if (status === 401 || status === 403) {
    return jsonError("Your fal key is invalid or lacks Agent access. Check FAL_KEY, or remove it to use demo mode.", 502, "bad_key");
  }
  if (status === 402) {
    return jsonError("Your fal key has no credits left. Add credits at fal.ai, or remove FAL_KEY to use demo mode.", 502, "no_credits");
  }
  if (status === 409 || status === 422) {
    return jsonError("That question is no longer open. The card has been refreshed.", 409, "stale_input");
  }
  console.error("[agent] request failed:", err);
  return jsonError("Couldn't reach the agent. Check your connection and retry.", 502, "transport");
}
