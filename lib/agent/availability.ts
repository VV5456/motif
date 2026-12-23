import "server-only";
import { describeError } from "../log";
import { getGateway, pauseLive } from "./gateway";
import type { AgentResponse } from "./types";
import { isNoCredits } from "./view";

/**
 * Notices when the fal key has stopped working, so everyone moves to sample pictures.
 * Call it with any error from a real request, before turning the error into a message.
 */
export async function noteLiveError(err: unknown): Promise<void> {
  const { status, message } = (err ?? {}) as { status?: number; message?: string };
  if (status === 402 || isNoCredits(message)) return pauseLive(describeError(err));
  // fal can also refuse one request with a key that's fine, so ask with a free read before switching.
  if ((status === 401 || status === 403) && !(await getGateway("live").keyWorks())) pauseLive(describeError(err));
}

/**
 * The same for a run that fal accepted but then couldn't pay for. The agent may carry on after one
 * image fails, so this also looks at each step. It reads only error fields: a prompt can say anything.
 */
export function noteLiveEnd(response: AgentResponse): void {
  const activities = response.fal.activities ?? [];
  const found = [
    errorText(response),
    errorText(response.fal.pending_submission),
    ...response.output.map(errorText),
    ...activities.map((a) => (a.kind === "tool" ? errorText(a.output) : null)),
  ].find((message) => isNoCredits(message));
  if (found) pauseLive(describeError({ name: "NoCredits", message: found }));
}

/** The `error` of anything that has one, as text. fal sends either a message or an object with one. */
function errorText(value: unknown): string | null {
  const error = (value as { error?: unknown } | null | undefined)?.error;
  if (typeof error === "string") return error;
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" ? message : null;
}
