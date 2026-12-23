import { noteLiveError } from "@/lib/agent/availability";
import { canReach, getGateway } from "@/lib/agent/gateway";
import { MockNotFoundError } from "@/lib/agent/mock/runtime";
import { isTerminal, turnStatusFor } from "@/lib/agent/view";
import { ensureWatcher, settle } from "@/lib/agent/watcher";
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
  const turn = getTurnByResponseId(user.id, id);
  if (!turn) return jsonError("Run not found.", 404);
  const mode = getConversation(user.id, turn.conversation_id)?.mode ?? "mock";
  if (!canReach(mode)) return jsonError("This run can't be reached right now.", 409, "wrong_mode");
  try {
    const snapshot = await getGateway(mode).cancel(id);
    saveTurnSnapshot(user.id, turn.id, snapshot, turnStatusFor(snapshot));
    // A run waiting for an answer has no watcher, so start one to record the final state.
    if (!isTerminal(snapshot)) ensureWatcher(user.id, turn.id, id);
    else void settle(user.id, turn.conversation_id, turn.id, snapshot, mode).catch(() => {});
    return Response.json({ snapshot });
  } catch (err) {
    if (err instanceof MockNotFoundError) {
      setTurnStatus(user.id, turn.id, "cancelled");
      return Response.json({ snapshot: null });
    }
    if (mode === "live") await noteLiveError(err);
    return agentErrorResponse(err);
  }
}
