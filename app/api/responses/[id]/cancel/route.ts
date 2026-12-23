import { canReach, getGateway } from "@/lib/agent/gateway";
import { MockNotFoundError } from "@/lib/agent/mock/runtime";
import { isTerminal, turnStatusFor } from "@/lib/agent/view";
import { ensureWatcher } from "@/lib/agent/watcher";
import { requireUser } from "@/lib/auth/session";
import { getConversation, getTurnByResponseId, saveTurnSnapshot, setTurnStatus } from "@/lib/db/repository";
import { agentErrorResponse, crossSiteError, jsonError } from "@/lib/http";

/** Stops a running response on the agent side, not just the local stream. */
export async function POST(request: Request, ctx: RouteContext<"/api/responses/[id]/cancel">) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(id);
  if (!turn) return jsonError("Run not found.", 404);
  const mode = getConversation(turn.conversation_id)?.mode ?? "mock";
  if (!canReach(mode)) return jsonError("This run can't be reached right now.", 409, "wrong_mode");
  try {
    const snapshot = await getGateway(mode).cancel(id);
    saveTurnSnapshot(turn.id, snapshot, turnStatusFor(snapshot));
    // A run waiting for an answer has no watcher, so start one to record the final state.
    if (!isTerminal(snapshot)) ensureWatcher(turn.id, id);
    return Response.json({ snapshot });
  } catch (err) {
    if (err instanceof MockNotFoundError) {
      setTurnStatus(turn.id, "cancelled");
      return Response.json({ snapshot: null });
    }
    return agentErrorResponse(err);
  }
}
