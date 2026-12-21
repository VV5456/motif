import { getGateway } from "@/lib/agent/gateway";
import { MockNotFoundError } from "@/lib/agent/mock/runtime";
import { turnStatusFor } from "@/lib/agent/view";
import { getTurnByResponseId, saveTurnSnapshot, setTurnStatus } from "@/lib/db/repository";
import { agentErrorResponse, jsonError } from "@/lib/http";

/** Stops a running response on the agent side, not just the local stream. */
export async function POST(_request: Request, ctx: RouteContext<"/api/responses/[id]/cancel">) {
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(id);
  if (!turn) return jsonError("Run not found.", 404);
  try {
    const snapshot = await getGateway().cancel(id);
    saveTurnSnapshot(turn.id, snapshot, turnStatusFor(snapshot));
    return Response.json({ snapshot });
  } catch (err) {
    if (err instanceof MockNotFoundError) {
      setTurnStatus(turn.id, "cancelled");
      return Response.json({ snapshot: null });
    }
    return agentErrorResponse(err);
  }
}
