import { z } from "zod";
import { getGateway } from "@/lib/agent/gateway";
import type { AgentAnswer } from "@/lib/agent/types";
import { turnStatusFor } from "@/lib/agent/view";
import { ensureWatcher } from "@/lib/agent/watcher";
import { getTurnByResponseId, saveTurnSnapshot } from "@/lib/db/repository";
import { agentErrorResponse, crossSiteError, jsonError } from "@/lib/http";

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
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(id);
  if (!turn) return jsonError("Run not found.", 404);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Invalid answer.", 400);
  const { inputRequestId, answer, idempotencyKey } = parsed.data;

  try {
    const snapshot = await getGateway().answer(id, inputRequestId, answer as AgentAnswer, {
      idempotencyKey,
    });
    saveTurnSnapshot(turn.id, snapshot, turnStatusFor(snapshot));
    ensureWatcher(turn.id, id);
    return Response.json({ snapshot });
  } catch (err) {
    return agentErrorResponse(err, { answering: true });
  }
}
