import "server-only";
import type { ApiErrorBody } from "./api-types";
import { describeError, redact } from "./log";
import { isLivePaused } from "./agent/gateway";
import { MockInputError, MockNotFoundError } from "./agent/mock/runtime";
import { PAUSED_MESSAGE, isNoCredits } from "./agent/view";

export function jsonError(
  message: string,
  status: number,
  code?: string,
  /** Where the failed turn was saved, so the browser can show it in the thread. */
  saved?: Pick<ApiErrorBody, "conversationId" | "turnId">,
) {
  return Response.json({ error: message, code, ...saved } satisfies ApiErrorBody, { status });
}

/** Too many requests in a short time. */
export function slowDown(what: string, seconds: number): Response {
  const wait =
    seconds < 90
      ? `${seconds} second${seconds === 1 ? "" : "s"}`
      : seconds < 90 * 60
        ? `${Math.ceil(seconds / 60)} minutes`
        : `${Math.ceil(seconds / 3600)} hours`;
  const body = { error: `${what} Try again in ${wait}.`, code: "slow_down" } satisfies ApiErrorBody;
  return Response.json(body, { status: 429, headers: { "Retry-After": String(seconds) } });
}

/**
 * Refuses requests that another website sends through the user's browser. Without this, any page
 * open while the app runs could start paid runs. Every route that changes something calls it.
 * It isn't a proxy.ts because that would cut uploads off at 10 MB.
 */
export function crossSiteError(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  let own: boolean;
  if (site) {
    own = site === "same-origin" || site === "none";
  } else if (origin) {
    // Browsers leave Sec-Fetch-Site out on plain http, except on localhost.
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    own = URL.canParse(origin) && new URL(origin).host === host;
  } else {
    own = true; // Not a browser, such as curl.
  }
  return own ? null : jsonError("This request came from another website, so it was refused.", 403, "cross_site");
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
  const { status, message, name } = (err ?? {}) as { status?: number; message?: string; name?: string };
  if (name === "MissingKeyError") {
    return error(
      "AGENT_MODE is live, but FAL_KEY isn't set. Add it to .env.local and restart, or remove AGENT_MODE to use sample pictures.",
      500,
      "no_key",
    );
  }
  // Checked before 401/403: fal can report an empty balance as a locked user.
  if (status === 402 || isNoCredits(message)) return error(PAUSED_MESSAGE, 502, "paused");
  if (status === 401 || status === 403) {
    // noteLiveError has already checked whether the key itself is the problem.
    return isLivePaused()
      ? error(PAUSED_MESSAGE, 502, "paused")
      : error("fal refused this request. Try describing it differently.", 502, "refused");
  }
  if (opts.answering && (status === 409 || status === 422)) {
    return error("That question is no longer open. The card has been refreshed.", 409, "stale_input");
  }
  if (status === 404) return error("fal no longer has this run. Retry to run it again.", 502, "not_found");
  if (status === 429) return error("fal is busy right now. Wait a moment and retry.", 502, "rate_limited");
  console.error("[agent] request failed:", describeError(err));
  if (status && status >= 400 && status < 500 && message) {
    return error(`fal couldn't accept this request: ${redact(message)}`, 502, "rejected");
  }
  return error("Couldn't reach the agent. Check your connection and retry.", 502, "transport");
}

const error = (message: string, status: number, code: string) => ({ message, status, code });

export function agentErrorResponse(err: unknown, opts: { answering?: boolean } = {}) {
  const e = agentErrorMessage(err, opts);
  return jsonError(e.message, e.status, e.code);
}
