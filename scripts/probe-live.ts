/**
 * One-off probe of the real fal Agent API. It answers the PRD's open question
 * "Does a $0-balance key accept agent requests that only ask questions?", and records
 * the raw snapshots to fixtures/ so the mock can be corrected against reality.
 *
 *   npm run probe:live            (reads FAL_KEY from .env.local)
 *
 * It sends one deliberately vague request with on_ambiguity: "ask", never answers
 * the question (so nothing is generated), and cancels the response if it starts generating.
 */
import { createFalClient, type AgentResponseView } from "@fal-ai/client";
import fs from "node:fs";
import path from "node:path";

const key = process.env.FAL_KEY;
if (!key) {
  console.error("No FAL_KEY. Put it in .env.local first.");
  process.exit(1);
}

const fal = createFalClient({ credentials: key });
const snapshots: AgentResponseView[] = [];
const outDir = path.resolve("fixtures");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `probe-${Date.now()}.json`);
const save = (extra: Record<string, unknown> = {}) =>
  fs.writeFileSync(outFile, JSON.stringify({ ...extra, snapshots }, null, 2));

async function main() {
  console.log("Sending a vague request (should come back as a clarifying question)…");
  let created: AgentResponseView;
  try {
    created = await fal.agent.responses.create(
      { input: "Make something for my brand", fal: { on_ambiguity: "ask" } },
      { idempotencyKey: crypto.randomUUID() },
    );
  } catch (err) {
    const e = err as { status?: number; message?: string };
    console.log(`Rejected at create: status=${e.status} message=${e.message}`);
    save({ createError: { status: e.status, message: e.message } });
    console.log(`→ A $0 key ${e.status === 402 ? "is NOT accepted (402)" : "failed"}. Saved ${outFile}`);
    return;
  }
  snapshots.push(created);
  console.log(`Accepted: ${created.id} (conversation ${created.fal.conversation_id})`);

  const deadline = AbortSignal.timeout(120_000);
  for await (const s of fal.agent.responses.stream(created.id, { signal: deadline })) {
    snapshots.push(s);
    const kinds = s.output.map((o) => (o.type === "fal.input_request" ? `input_request:${o.kind}` : o.type));
    console.log(`#${s.fal.sequence_number} ${s.status}/${s.fal.phase} [${kinds.join(", ")}]`);
    const generating = s.output.some((o) => o.type === "fal.operation" && o.kind.includes("generat"));
    if (generating && s.status === "in_progress") {
      console.log("It started generating without asking. Cancelling so nothing is billed…");
      snapshots.push(await fal.agent.responses.cancel(created.id));
      break;
    }
  }
  save();
  const last = snapshots[snapshots.length - 1];
  console.log(
    last.fal.phase === "waiting_for_input"
      ? `→ Yes: a $0 key gets a clarifying question. Pending: ${last.pending_inputs.map((p) => p.kind).join(", ")}`
      : `→ Ended as ${last.status}${last.error ? `: ${last.error.code} ${last.error.message}` : ""}`,
  );
  console.log(`Snapshots saved to ${outFile}`);
}

main().catch((err) => {
  save({ error: String(err) });
  console.error(err);
  process.exit(1);
});
