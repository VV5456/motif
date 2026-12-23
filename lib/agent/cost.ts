import "server-only";
import { getGateway } from "./gateway";
import type { AgentMode, AgentResponse } from "./types";
import { generationRequestIds, responseCostUsd } from "./view";

/**
 * What one turn cost in USD, or null if fal hasn't priced it yet. fal prices a generation some
 * time after it finishes, so each turn is matched by its own request ids. Comparing conversation
 * totals instead would put a late price on the next turn.
 */
export async function turnCostUsd(response: AgentResponse, mode: AgentMode): Promise<number | null> {
  const own = responseCostUsd(response);
  if (own !== null) return own;
  const ids = generationRequestIds(response);
  if (ids.length === 0) return null;
  return (await priceGenerations(response.fal.conversation_id, ids, mode))?.usd ?? null;
}

/** What fal has charged for these generations. `usd` is null while the price isn't known. */
export async function priceGenerations(
  falConversationId: string,
  ids: string[],
  mode: AgentMode,
): Promise<{ usd: number | null; settling: boolean } | null> {
  const costs = await getGateway(mode).generationCosts(falConversationId);
  if (!costs) return null;
  const { byRequest, settling } = costs;
  const priced = ids.filter((id) => byRequest[id] !== undefined);
  if (priced.length === 0 || (priced.length < ids.length && settling)) return { usd: null, settling };
  return { usd: priced.reduce((sum, id) => sum + byRequest[id], 0) / 1e9, settling };
}
