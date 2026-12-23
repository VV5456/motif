import { turnCostUsd } from "@/lib/agent/cost";
import { canReach } from "@/lib/agent/gateway";
import type { AgentResponseView } from "@/lib/agent/types";
import { requireUser } from "@/lib/auth/session";
import { getConversation, getTurnByResponseId } from "@/lib/db/repository";
import { jsonError } from "@/lib/http";
import { recordCost } from "@/lib/spending";

/** The cost of a finished run. fal prices generations late, so the browser asks a few times. */
export async function GET(_request: Request, ctx: RouteContext<"/api/responses/[id]/cost">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(user.id, id);
  if (!turn) return jsonError("Run not found.", 404);
  let costUsd = turn.cost_usd;
  const mode = getConversation(user.id, turn.conversation_id)?.mode ?? "mock";
  if (costUsd === null && turn.last_snapshot_json && canReach(mode)) {
    costUsd = await turnCostUsd(JSON.parse(turn.last_snapshot_json) as AgentResponseView, mode);
    if (costUsd !== null) recordCost(user.id, turn.id, costUsd);
  }
  return Response.json({ costUsd });
}
