// Loaded into the test server before the app. It answers in fal's place and refuses every other
// address, so a test can't reach the internet, spend credits or use a real key.
//
// A marker in the prompt picks what happens:  "[slow]" runs until stopped, "[ask]" waits for an approval,
// "[refuse]" is turned down with a good key, "[broke]" runs out of credits part-way, and anything
// else makes one picture. Keys containing "good" work.
import fs from "node:fs";

const PRICE_USD = Number(process.env.FAKE_PRICE_USD ?? "0.05");
/** While this file exists, prices aren't ready yet. */
const UNPRICED_FLAG = process.env.FAKE_UNPRICED_FLAG;
/** While this file exists, finished pictures take a while to download. */
const HOLD_FILES = process.env.FAKE_HOLD_FILES;
const LOG = process.env.FAKE_LOG;
/** Where each message sent to the agent is written, one JSON object a line. */
const SENT = process.env.FAKE_SENT;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const runs = new Map();
const newId = (kind) => `${kind}_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
const json = (body, status = 200) => Response.json(body, { status });
const failure = (status, message) => json({ error: { message } }, status);

function change(run, edit) {
  edit(run.response);
  run.response.fal.sequence_number += 1;
  run.wake.forEach((wake) => wake());
  run.wake = [];
}

function finish(run) {
  if (run.response.status !== "in_progress") return;
  change(run, (r) => {
    r.fal.phase = "finished";
    if (run.text.includes("[broke]")) {
      r.status = "failed";
      r.error = { message: "User is locked. Reason: Exhausted balance." };
      return;
    }
    r.status = "completed";
    const id = newId("art");
    r.output.push({
      id,
      type: "fal.artifact",
      media_type: "image",
      files: [{ url: `https://v3.fal.media/files/${id}.png`, mime_type: "image/png", role: "primary" }],
      metadata: { request_id: newId("req"), model: "fal-ai/flux/schnell" },
    });
    r.fal.final_artifact_ids = [id];
  });
}

function create(body) {
  if (SENT) fs.appendFileSync(SENT, `${JSON.stringify(body)}\n`);
  const text = body.input[0].content.map((c) => c.text ?? "").join(" ");
  if (text.includes("[refuse]")) return failure(403, "This request isn't allowed.");
  const run = {
    text,
    wake: [],
    response: {
      id: newId("resp"),
      status: "in_progress",
      output: [],
      usage: null,
      error: null,
      fal: {
        conversation_id: body.conversation ?? newId("conv"),
        phase: "running",
        sequence_number: 1,
        pending_input_ids: [],
        final_artifact_ids: [],
      },
    },
  };
  runs.set(run.response.id, run);
  if (text.includes("[ask]")) {
    const id = newId("ask");
    run.response.output.push({
      id,
      type: "fal.input_request",
      kind: "approval",
      status: "pending",
      prompt: "Go ahead?",
      operations: [],
    });
    run.response.fal.pending_input_ids = [id];
    run.response.fal.phase = "waiting_for_input";
  } else if (!text.includes("[slow]")) {
    setTimeout(() => finish(run), 200);
  }
  return json(run.response);
}

function answer(run, body) {
  change(run, (r) => {
    r.output.find((o) => o.id === body.input_request_id).status = "answered";
    r.fal.pending_input_ids = [];
    r.fal.phase = "running";
  });
  setTimeout(() => finish(run), 200);
  return json(run.response);
}

function cancel(run) {
  change(run, (r) => {
    r.status = "cancelled";
    r.fal.phase = "finished";
    r.fal.pending_input_ids = [];
  });
  return json(run.response);
}

/** Stays open until something changes, then ends, and the SDK reads the run again. */
function stream(run, after, signal) {
  if (run.response.fal.sequence_number > after) {
    return new Response("", { headers: { "content-type": "text/event-stream" } });
  }
  const body = new ReadableStream({
    start(controller) {
      const end = () => {
        try {
          controller.close();
        } catch {}
      };
      run.wake.push(end);
      signal?.addEventListener("abort", end);
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

function prices(conversationId) {
  const settling = !!UNPRICED_FLAG && fs.existsSync(UNPRICED_FLAG);
  const costsByRequestId = {};
  for (const { response } of runs.values()) {
    if (settling || response.fal.conversation_id !== conversationId) continue;
    for (const o of response.output) if (o.metadata) costsByRequestId[o.metadata.request_id] = PRICE_USD * 1e9;
  }
  return json({ costsByRequestId, pricingSettling: settling });
}

async function fakeFetch(input, init) {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (LOG) fs.appendFileSync(LOG, `${request.method} ${url.host}${url.pathname}\n`);

  while (url.host === "v3.fal.media" && HOLD_FILES && fs.existsSync(HOLD_FILES)) await new Promise((r) => setTimeout(r, 50));
  if (url.host === "v3.fal.media") return new Response(PNG, { headers: { "content-type": "image/png" } });
  if (url.host === "upload.test") return new Response(null, { status: 200 });
  if (url.host !== "fal.ai" && url.host !== "rest.fal.ai") throw new Error(`Blocked in tests: ${url.host}`);

  if (!request.headers.get("authorization")?.includes("good")) return failure(401, "Invalid or expired key.");
  if (url.host === "rest.fal.ai") {
    return json({ upload_url: "https://upload.test/put", file_url: `https://v3.fal.media/files/${newId("up")}.png` });
  }

  const path = url.pathname.replace("/api/agent-v2/sdk", "");
  if (path === "/conversations") return json({ data: [], has_more: false });
  const summary = path.match(/^\/conversations\/([^/]+)\/generation-summary$/);
  if (summary) return prices(summary[1]);
  if (path === "/responses") return create(await request.json());
  const [, id, action] = path.match(/^\/responses\/([^/]+)(?:\/(\w+))?$/) ?? [];
  const run = runs.get(id);
  if (!run) return failure(404, "No such run.");
  if (action === "input") return answer(run, await request.json());
  if (action === "cancel") return cancel(run);
  return url.searchParams.has("stream") ? stream(run, Number(url.searchParams.get("starting_after")), request.signal) : json(run.response);
}

globalThis.fetch = fakeFetch;
