import { turnCostUsd } from "@/lib/agent/cost";
import { getGateway } from "@/lib/agent/gateway";
import type { AgentResponseView } from "@/lib/agent/types";
import { getConversation, getTurnByResponseId, setTurnCost } from "@/lib/db/repository";
import { jsonError } from "@/lib/http";

/** The cost of a finished run. fal prices generations late, so the browser asks a few times. */
export async function GET(_request: Request, ctx: RouteContext<"/api/responses/[id]/cost">) {
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(id);
  if (!turn) return jsonError("Run not found.", 404);
  let costUsd = turn.cost_usd;
  const sameMode = getConversation(turn.conversation_id)?.mode === getGateway().mode;
  if (costUsd === null && turn.last_snapshot_json && sameMode) {
    costUsd = await turnCostUsd(JSON.parse(turn.last_snapshot_json) as AgentResponseView);
    if (costUsd !== null) setTurnCost(turn.id, costUsd);
  }
  return Response.json({ costUsd });
}
