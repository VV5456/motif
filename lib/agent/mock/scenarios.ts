import type { AgentArtifact, AgentOperation } from "../types";
import {
  mediaArtifact,
  mockId,
  operation,
  planMessage,
  textMessage,
  type Scenario,
  type ScenarioRuntime,
} from "./runtime";

/** Sample media in public/mock: real results made with this app. */
const MEDIA = {
  mug: ["/mock/mug-1.jpg", "/mock/mug-2.jpg"],
  series: ["/mock/day.jpg", "/mock/night.jpg"],
  poster: ["/mock/poster-1.jpg", "/mock/poster-2.jpg"],
  generic: ["/mock/generic-1.jpg", "/mock/generic-2.jpg"],
  edit: "/mock/mug-red.jpg",
  reference: "/mock/day.jpg",
};

const IMAGE_MODEL = "FLUX schnell";
const EDIT_MODEL = "Nano Banana 2.1";
const ENDPOINTS: Record<string, string> = {
  [IMAGE_MODEL]: "fal-ai/flux/schnell",
  [EDIT_MODEL]: "google/nano-banana-2.1/edit",
};
const IMAGE_COST = 0.003;
const EDIT_COST = 0.045;

// ---- shared steps -----------------------------------------------------------

async function understand(rt: ScenarioRuntime, name = "Understanding your request") {
  const op = operation("analysis", name);
  rt.push(op);
  await rt.wait(900);
  rt.patch<AgentOperation>(op.id, (o) => (o.status = "completed"));
}

async function chooseModel(rt: ScenarioRuntime, model: string) {
  const op = operation("model_selection", "Choosing a model");
  rt.push(op);
  await rt.tool("get_model_schema", "Fetching model", 1000, { endpointId: ENDPOINTS[model], title: model });
  rt.patch<AgentOperation>(op.id, (o) => {
    o.status = "completed";
    o.name = `Chose ${model}`;
  });
}

/** Generates `urls.length` images one by one; optionally fails after the first. */
async function generateImages(
  rt: ScenarioRuntime,
  urls: string[],
  opts: { failAfter?: number; label?: string; model?: string } = {},
): Promise<AgentArtifact[]> {
  const total = urls.length;
  await rt.tool("submit_single_model_run", "Calling model", 500, {
    runId: mockId("run"),
    status: "queued",
    attempt: 1,
    message: "Demo run. Nothing was sent to fal.",
    requestId: mockId("req"),
  });
  const op = operation("generation", opts.label ?? `Generating ${total} images`, total);
  rt.push(op);
  const made: AgentArtifact[] = [];
  for (let i = 0; i < total; i++) {
    rt.patch<AgentOperation>(op.id, (o) => {
      o.progress = { completed: i, total, message: `Generating ${i + 1} of ${total}` };
    });
    await rt.wait(1800);
    if (opts.failAfter !== undefined && i >= opts.failAfter) {
      rt.patch<AgentOperation>(op.id, (o) => {
        o.status = "failed";
        o.error = {
          code: "model_timeout",
          message: `The image model timed out while making image ${i + 1} of ${total}.`,
        };
      });
      return made;
    }
    const art = mediaArtifact("image", urls[i], op.id, { model: opts.model ?? IMAGE_MODEL });
    made.push(art);
    rt.update((r) => {
      r.output.push(art);
      const o = r.output.find((x) => x.id === op.id) as AgentOperation;
      o.artifact_ids.push(art.id);
      o.progress = { completed: i + 1, total, message: `Generated ${i + 1} of ${total}` };
    });
  }
  rt.patch<AgentOperation>(op.id, (o) => (o.status = "completed"));
  return made;
}

// ---- 1. clear image request ------------------------------------------------------------

/** `again`: another version of the same request, so the samples swap places. */
export function imageScenario(prompt: string, again = false): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt);
    await makeImages(rt, prompt, again);
  };
}

const isProduct = (prompt: string) => /\bmug|coffee|ceramic|product/i.test(prompt);

async function makeImages(rt: ScenarioRuntime, prompt: string, again = false) {
  const product = isProduct(prompt);
  const samples = product ? MEDIA.mug : /\bposter|event\b/i.test(prompt) ? MEDIA.poster : MEDIA.generic;
  const urls = again ? [...samples].reverse() : samples;
  rt.push(
    planMessage("Plan", [
      "Expand your request into a detailed prompt",
      `Use ${IMAGE_MODEL}: ${product ? "fast and great at product shots" : "fast, detailed and good value"}`,
      "Generate 2 variations so you can pick",
    ]),
  );
  await rt.wait(600);
  await chooseModel(rt, IMAGE_MODEL);
  const made = await generateImages(rt, urls);
  rt.push(
    textMessage(
      samples === MEDIA.generic
        ? "Here are **two variations**. They're sample images, because the demo can't draw your own idea. The real agent will."
        : `I used ${IMAGE_MODEL} to make **two variations**. Pick one and use **Edit this** to refine it.`,
    ),
  );
  rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: IMAGE_COST * made.length });
}

// ---- 2. vague request -> clarification -> images ----------------------------------------

export function clarifyScenario(): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt);
    const formatQ = mockId("q");
    const styleQ = mockId("q");
    const answer = await rt.ask({
      id: mockId("ir"),
      type: "fal.input_request",
      kind: "clarification",
      status: "pending",
      prompt: "A couple of quick choices so it fits where people will see it:",
      questions: [
        {
          id: formatQ,
          text: "Where will you post it?",
          multiple: false,
          allow_text: false,
          options: [
            { id: "feed", label: "Feed post", description: "Portrait, 4:5" },
            { id: "story", label: "Story", description: "Vertical, 9:16" },
          ],
        },
        {
          id: styleQ,
          text: "What look are you going for?",
          multiple: false,
          allow_text: true,
          options: [
            { id: "airy", label: "Bright and airy" },
            { id: "rustic", label: "Warm and rustic" },
            { id: "bold", label: "Bold and colorful" },
          ],
        },
      ],
    });
    const answers = answer.kind === "answers" ? answer.answers : [];
    const format = answers.find((a) => a.question_id === formatQ)?.selected_option_ids[0];
    const style = answers.find((a) => a.question_id === styleQ);
    const styleText =
      style?.text?.trim() ||
      { airy: "bright and airy", rustic: "warm and rustic", bold: "bold and colorful" }[
        style?.selected_option_ids[0] ?? "rustic"
      ] ||
      "warm and rustic";
    const isStory = format === "story";
    rt.push(
      planMessage("Plan", [
        `${isStory ? "Vertical 9:16 story" : "Portrait 4:5 feed post"} with a ${styleText} look`,
        `Use ${IMAGE_MODEL}`,
        "Generate 2 options",
      ]),
    );
    await rt.wait(500);
    await chooseModel(rt, IMAGE_MODEL);
    const made = await generateImages(rt, MEDIA.poster);
    rt.push(
      textMessage(
        `I used ${IMAGE_MODEL} to make two ${isStory ? "story" : "feed"} options. Both have the ${styleText} look you picked.`,
      ),
    );
    rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: IMAGE_COST * made.length });
  };
}

// ---- 3. video, audio or 3D: not supported yet ---------------------------------------------

export function imagesOnlyScenario(): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt);
    rt.push(textMessage("I can only make still images for now. Want me to make this as an image instead?"));
    rt.finish({ finalArtifactIds: [], costUsd: 0 });
  };
}

// ---- 4. edit an attachment or an earlier result -----------------------------------------

/** `earlier`: the message changes a result from this chat that wasn't picked by hand. */
export function editScenario({ earlier = false } = {}): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt, earlier ? "Finding the image you mean" : "Looking at your image");
    await makeEdit(rt, earlier);
  };
}

async function makeEdit(rt: ScenarioRuntime, earlier: boolean) {
  rt.push(
    planMessage("Plan", [
      earlier ? "Start from your latest image" : "Start from the image you gave me",
      `Use ${EDIT_MODEL} to make the change`,
      "Keep everything else the same",
    ]),
  );
  await rt.wait(500);
  await chooseModel(rt, EDIT_MODEL);
  const made = await generateImages(rt, [MEDIA.edit], { label: "Editing your image", model: EDIT_MODEL });
  rt.push(
    textMessage(
      earlier
        ? `I used ${EDIT_MODEL} to make the change. I changed your latest image rather than starting over, so the rest of the scene stays the same.`
        : `I used ${EDIT_MODEL} to make the change. The rest of the scene stays the same.`,
    ),
  );
  rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: EDIT_COST });
}

// ---- 5. a new image guided by earlier results ---------------------------------------------

export function referenceScenario(): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt, "Studying your references");
    await chooseModel(rt, EDIT_MODEL);
    const made = await generateImages(rt, [MEDIA.reference], {
      label: "Making a new image from your references",
      model: EDIT_MODEL,
    });
    rt.push(
      textMessage(
        `I used ${EDIT_MODEL} to make a new image guided by your references. The originals are unchanged.`,
      ),
    );
    rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: EDIT_COST });
  };
}

// ---- 6. several connected pieces, each building on the last ---------------------------------

export function seriesScenario(): Scenario {
  const [hero, match] = MEDIA.series;
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt, "Breaking your request into steps");
    rt.push(
      planMessage("Plan", [
        `Make the main image with ${IMAGE_MODEL}`,
        `Use it as the reference for a matching version with ${EDIT_MODEL}`,
      ]),
    );
    await rt.wait(600);
    const first = await generateImages(rt, [hero], { label: "Step 1 of 2: main image" });
    const second = await generateImages(rt, [match], {
      label: "Step 2 of 2: matching version",
      model: EDIT_MODEL,
    });
    rt.push(
      textMessage(
        `Both pieces are ready. I used ${IMAGE_MODEL} for the first and ${EDIT_MODEL} to make the second from it, so they match.`,
      ),
    );
    rt.finish({
      finalArtifactIds: [...first, ...second].map((a) => a.id),
      costUsd: IMAGE_COST + EDIT_COST,
    });
  };
}

// ---- 7. a follow-up that could be an edit or a new image --------------------------------------

export function unclearFollowUpScenario(prompt: string): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    const id = mockId("q");
    const answer = await rt.ask({
      id: mockId("ir"),
      type: "fal.input_request",
      kind: "clarification",
      status: "pending",
      prompt: "Just checking before I make anything:",
      questions: [
        {
          id,
          text: `Is "${prompt}" a change to your latest image, or a new one?`,
          multiple: false,
          allow_text: false,
          options: [
            { id: "edit", label: "Change my latest image" },
            { id: "new", label: "Make a new image" },
          ],
        },
      ],
    });
    const choice = answer.kind === "answers" ? answer.answers[0]?.selected_option_ids[0] : "new";
    if (choice === "edit") await makeEdit(rt, true);
    else await makeImages(rt, prompt);
  };
}

// ---- 8. a step fails -------------------------------------------------------------------

export function failScenario(): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt);
    await chooseModel(rt, IMAGE_MODEL);
    const made = await generateImages(rt, MEDIA.generic, { failAfter: 1 });
    rt.fail(
      {
        code: "model_timeout",
        message:
          "The image model timed out before finishing the second image. The first one is kept above. Retry to try again.",
      },
      IMAGE_COST * made.length,
    );
  };
}
