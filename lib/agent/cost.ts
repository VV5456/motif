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
  const costs = await getGateway(mode).generationCosts(response.fal.conversation_id);
  if (!costs) return null;
  const priced = ids.filter((id) => costs.byRequest[id] !== undefined);
  if (priced.length === 0 || (priced.length < ids.length && costs.settling)) return null;
  return priced.reduce((sum, id) => sum + costs.byRequest[id], 0) / 1e9;
}
