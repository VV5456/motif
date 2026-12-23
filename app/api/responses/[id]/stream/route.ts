import { canReach, getGateway } from "@/lib/agent/gateway";
import { MockNotFoundError } from "@/lib/agent/mock/runtime";
import { ensureWatcher, recordArtifacts, whenSettled } from "@/lib/agent/watcher";
import { requireUser, stillSignedIn } from "@/lib/auth/session";
import { getConversation, getTurnByResponseId, setTurnStatus } from "@/lib/db/repository";
import { jsonError } from "@/lib/http";
import { describeError } from "@/lib/log";

const HEARTBEAT_MS = 15_000;

/**
 * SSE: `event: snapshot` with a full AgentResponseView, repeated, then `event: end`.
 * The gateway yields the current snapshot first, so reconnecting after a reload just works.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/responses/[id]/stream">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const turn = getTurnByResponseId(user.id, id);
  if (!turn) return jsonError("Run not found.", 404);

  const mode = getConversation(user.id, turn.conversation_id)?.mode ?? "mock";

  const encoder = new TextEncoder();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (!closed) controller.enqueue(encoder.encode(chunk));
      };
      const event = (name: string, data: unknown) =>
        send(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      // Signing in is checked when the stream opens, so it's checked again for as long as it stays open.
      const heartbeat = setInterval(() => {
        if (stillSignedIn(user)) return send(": keep-alive\n\n");
        event("signed_out", {});
        abort.abort();
        close();
      }, HEARTBEAT_MS);
      const close = () => {
        if (closed) return;
        clearInterval(heartbeat);
        closed = true;
        controller.close();
      };

      // Finished or interrupted turns: replay what we stored and stop.
      if (turn.status !== "running" && turn.status !== "waiting") {
        if (turn.last_snapshot_json) event("snapshot", JSON.parse(turn.last_snapshot_json));
        event("end", { status: turn.status, error: turn.error_message, costUsd: turn.cost_usd });
        return close();
      }
      // A live run while the settings force samples: it can't be followed here, but it isn't lost either.
      if (!canReach(mode)) {
        if (turn.last_snapshot_json) event("snapshot", JSON.parse(turn.last_snapshot_json));
        event("end", { status: "interrupted" });
        return close();
      }

      try {
        ensureWatcher(user.id, turn.id, id);
        for await (const snapshot of getGateway(mode).stream(id, abort.signal)) {
          recordArtifacts(user.id, turn.conversation_id, turn.id, snapshot);
          event("snapshot", snapshot);
        }
        // Live cost can need one more call to fal after the run ends, so give it a moment.
        await whenSettled(id, 5_000);
        event("end", { status: "stopped", costUsd: getTurnByResponseId(user.id, id)?.cost_usd ?? null });
      } catch (err) {
        if (abort.signal.aborted) return close();
        if (err instanceof MockNotFoundError) {
          setTurnStatus(user.id, turn.id, "interrupted");
          if (turn.last_snapshot_json) event("snapshot", JSON.parse(turn.last_snapshot_json));
          event("end", { status: "interrupted" });
        } else {
          console.warn(`[stream] ${id}: ${describeError(err)}`);
          event("stream_error", { error: "Lost the connection to the agent. Reconnecting…" });
        }
      }
      close();
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
