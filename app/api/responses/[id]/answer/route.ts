import { z } from "zod";
import { noteLiveError } from "@/lib/agent/availability";
import { canReach, getGateway, modeFor } from "@/lib/agent/gateway";
import type { AgentAnswer } from "@/lib/agent/types";
import { turnStatusFor } from "@/lib/agent/view";
import { ensureWatcher } from "@/lib/agent/watcher";
import { requireUser } from "@/lib/auth/session";
import { getConversation, getTurnByResponseId, saveTurnSnapshot } from "@/lib/db/repository";
import { agentErrorResponse, crossSiteError, jsonError, slowDown } from "@/lib/http";
import { countMessage } from "@/lib/rate-limit";
import { ALLOWANCE_MESSAGE, canContinue } from "@/lib/spending";

const Answer = z.union([
  z.object({
    kind: z.literal("answers"),
    answers: z
      .array(
        z.object({
          question_id: z.string(),
          selected_option_ids: z.array(z.string()),
          text: z.string().max(2000).optional(),
        }),
      )
      .min(1),
  }),
  z.object({ kind: z.literal("approval"), decision: z.enum(["approve", "reject"]) }),
]);

const Body = z.object({
  inputRequestId: z.string().min(1),
  answer: Answer,
  idempotencyKey: z.string().min(8).max(100),
});

/** Answers a question or approval. The client then reopens the stream. */
export async function POST(request: Request, ctx: RouteContext<"/api/responses/[id]/answer">) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(user.id, id);
  if (!turn) return jsonError("Run not found.", 404);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Invalid answer.", 400);
  const { inputRequestId, answer, idempotencyKey } = parsed.data;

  const mode = getConversation(user.id, turn.conversation_id)?.mode ?? "mock";
  // Saying no spends nothing, so it works whenever the agent can be reached at all.
  const spends = !(answer.kind === "approval" && answer.decision === "reject");
  if (spends ? mode === "live" && modeFor(user) !== "live" : !canReach(mode)) {
    return jsonError("This chat can be viewed but not continued right now. Start a new one.", 409, "wrong_mode");
  }

  if (spends) {
    const wait = countMessage(user.id);
    if (wait !== null) return slowDown("You're answering too quickly.", wait);
  }
  if (spends && mode === "live" && !(await canContinue(user.id))) {
    return jsonError(ALLOWANCE_MESSAGE, 402, "allowance");
  }

  try {
    const snapshot = await getGateway(mode).answer(id, inputRequestId, answer as AgentAnswer, {
      idempotencyKey,
    });
    saveTurnSnapshot(user.id, turn.id, snapshot, turnStatusFor(snapshot));
    ensureWatcher(user.id, turn.id, id);
    return Response.json({ snapshot });
  } catch (err) {
    if (mode === "live") await noteLiveError(err);
    return agentErrorResponse(err, { answering: true });
  }
}
