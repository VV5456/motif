import "server-only";
import type { ApiErrorBody } from "./api-types";
import { MockInputError, MockNotFoundError } from "./agent/mock/runtime";
import { NO_CREDITS_MESSAGE, isNoCredits } from "./agent/view";

export function jsonError(
  message: string,
  status: number,
  code?: string,
  /** Where the failed turn was saved, so the browser can show it in the thread. */
  saved?: Pick<ApiErrorBody, "conversationId" | "turnId">,
) {
  return Response.json({ error: message, code, ...saved } satisfies ApiErrorBody, { status });
}

/**
 * Turns SDK and mock errors into plain-language messages (PRD: errors say what happened
 * and what to do). AgentRequestError is duck-typed so mock mode never loads the SDK.
 */
export function agentErrorMessage(
  err: unknown,
  opts: { answering?: boolean } = {},
): { message: string; status: number; code: string } {
  if (err instanceof MockInputError) return error(err.message, 409, "stale_input");
  if (err instanceof MockNotFoundError) {
    return error("This run is no longer available. The server restarted. Retry to run it again.", 410, "interrupted");
  }
  const { status, message } = (err ?? {}) as { status?: number; message?: string };
  // Checked before 401/403: fal can report an empty balance as a locked user.
  if (status === 402 || isNoCredits(message)) return error(NO_CREDITS_MESSAGE, 502, "no_credits");
  if (status === 401 || status === 403) {
    return error("Your fal key is invalid or lacks Agent access. Check FAL_KEY, or remove it to use demo mode.", 502, "bad_key");
  }
  if (opts.answering && (status === 409 || status === 422)) {
    return error("That question is no longer open. The card has been refreshed.", 409, "stale_input");
  }
  if (status === 404) return error("fal no longer has this run. Retry to run it again.", 502, "not_found");
  if (status === 429) return error("fal is busy right now. Wait a moment and retry.", 502, "rate_limited");
  console.error("[agent] request failed:", err);
  if (status && status >= 400 && status < 500 && message) {
    return error(`fal couldn't accept this request: ${message}`, 502, "rejected");
  }
  return error("Couldn't reach the agent. Check your connection and retry.", 502, "transport");
}

const error = (message: string, status: number, code: string) => ({ message, status, code });

export function agentErrorResponse(err: unknown, opts: { answering?: boolean } = {}) {
  const e = agentErrorMessage(err, opts);
  return jsonError(e.message, e.status, e.code);
}
