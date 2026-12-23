import "server-only";
import { priceGenerations } from "./agent/cost";
import { canReach } from "./agent/gateway";
import type { AgentResponseView } from "./agent/types";
import { generationRequestIds } from "./agent/view";
import { db } from "./db";
import { setTurnCost } from "./db/repository";
import { addHold, removeHold, setCost, setUnpriced, spendLimit, spentUsd, unpriced } from "./db/spending";

/** Held for each message until fal gives the real price. A little over the dearest edit so far. */
const HOLD_USD = 0.07;
/** fal prices a run after it ends. If there's still nothing after this long, nothing was charged. */
const GIVE_UP_MS = 10 * 60_000;
const CHECKS_MS = [5_000, 20_000, 60_000, 180_000, GIVE_UP_MS + 10_000];

export const ALLOWANCE_MESSAGE =
  "You've used your image allowance. You can still open and download everything you've made.";

function fits(userId: string, extra: number): boolean {
  const limit = spendLimit(db(), userId);
  // A tiny margin, so adding up fractions of a cent can't tip an exact match over.
  return limit === null || spentUsd(db(), userId) + extra <= limit + 1e-9;
}

/** Room for another message. Asks fal for missing prices before saying no. */
export async function canStart(userId: string): Promise<boolean> {
  if (fits(userId, HOLD_USD)) return true;
  await priceFinished(userId);
  return fits(userId, HOLD_USD);
}

/** Sets money aside for a message. False if it doesn't fit, checked again because time has passed. */
export function hold(userId: string, turnId: string): boolean {
  if (!fits(userId, HOLD_USD)) return false;
  addHold(db(), userId, turnId, HOLD_USD);
  return true;
}

/** fal refused the message, so it cost nothing. */
export function release(userId: string, turnId: string): void {
  removeHold(db(), userId, turnId);
}

/** Room for a run that is waiting for an answer to go on. Its own hold is already in the total. */
export async function canContinue(userId: string): Promise<boolean> {
  if (fits(userId, 0)) return true;
  await priceFinished(userId);
  return fits(userId, 0);
}

export function recordCost(userId: string, turnId: string, usd: number): void {
  setTurnCost(userId, turnId, usd);
  setCost(db(), userId, turnId, usd);
}

/** A real run has ended. Swaps its hold for the cost, now or once fal has priced it. */
export function recordEnd(userId: string, turnId: string, snapshot: AgentResponseView, cost: number | null): void {
  const requestIds = generationRequestIds(snapshot);
  if (cost !== null || requestIds.length === 0) return recordCost(userId, turnId, cost ?? 0);
  setUnpriced(db(), userId, turnId, { falConversationId: snapshot.fal.conversation_id, requestIds });
  // The browser asks too, but it may be closed by now.
  for (const ms of CHECKS_MS) setTimeout(() => void priceFinished(userId), ms).unref();
}

async function priceFinished(userId: string): Promise<void> {
  if (!canReach("live")) return;
  await Promise.all(
    unpriced(db(), userId).map(async (run) => {
      const price = await priceGenerations(run.fal_conversation_id, JSON.parse(run.request_ids) as string[], "live");
      if (!price) return;
      const nothingCharged = !price.settling && Date.now() - run.finished_at > GIVE_UP_MS;
      const usd = price.usd ?? (nothingCharged ? 0 : null);
      if (usd !== null) recordCost(userId, run.turn_id, usd);
    }),
  );
}
