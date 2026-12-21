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

/** Sample media in public/mock. Swap a file for a real fal output with the same name. */
const MEDIA = {
  mug: ["/mock/mug-1.jpg", "/mock/mug-2.jpg"],
  bakeryFeed: ["/mock/bakery-1.jpg", "/mock/bakery-2.jpg"],
  bakeryStory: ["/mock/bakery-2.jpg", "/mock/bakery-1.jpg"],
  generic: ["/mock/generic-1.jpg", "/mock/generic-2.jpg"],
  edit: "/mock/beach-edit.jpg",
  waves: "/mock/waves-sunset.mp4",
  animated: "/mock/animated.mp4",
};

const IMAGE_MODEL = "FLUX.1 [dev]";
const EDIT_MODEL = "FLUX.1 Kontext [pro]";
const VIDEO_MODEL = "Kling 2.1 Standard";
const IMAGE_COST = 0.025;
const EDIT_COST = 0.04;
const VIDEO_COST = 0.28;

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
  await rt.wait(1000);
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

export function imageScenario(prompt: string): Scenario {
  const product = /\bmug|coffee|ceramic|product/i.test(prompt);
  const urls = product ? MEDIA.mug : MEDIA.generic;
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt);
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
        "Here are **two variations**. Pick the one you like and use **Edit this** to refine it, or **Animate this** to turn it into a short video.",
      ),
    );
    rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: IMAGE_COST * made.length });
  };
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
      prompt: "A couple of quick choices so the result fits your feed:",
      questions: [
        {
          id: formatQ,
          text: "Where will you post it?",
          multiple: false,
          allow_text: false,
          options: [
            { id: "feed", label: "Feed post", description: "Square, 1:1" },
            { id: "story", label: "Story or Reel", description: "Vertical, 9:16" },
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
        `${isStory ? "Vertical 9:16 story" : "Square 1:1 feed post"} with a ${styleText} look`,
        `Use ${IMAGE_MODEL}`,
        "Generate 2 options",
      ]),
    );
    await rt.wait(500);
    await chooseModel(rt, IMAGE_MODEL);
    const made = await generateImages(rt, isStory ? MEDIA.bakeryStory : MEDIA.bakeryFeed);
    rt.push(
      textMessage(
        `Two ${isStory ? "story" : "feed"} options with a ${styleText} look. Want a version with your bakery's name on it? Just ask.`,
      ),
    );
    rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: IMAGE_COST * made.length });
  };
}

// ---- 3. video with approval ------------------------------------------------------------

export function videoScenario(fromImage: boolean): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt, fromImage ? "Looking at your image" : "Understanding your request");
    const plan = planMessage("Plan", [
      fromImage ? "Use your image as the first frame" : "Write a cinematic shot description",
      `Use ${VIDEO_MODEL}: smooth motion at a reasonable price`,
      "Render a 5-second 720p clip",
    ]);
    rt.push(plan);
    await rt.wait(700);
    rt.update((r) => {
      r.usage = { cost: { currency: "USD", estimated: VIDEO_COST } };
    });
    const decision = await rt.ask({
      id: mockId("ir"),
      type: "fal.input_request",
      kind: "approval",
      status: "pending",
      prompt: `Make a 5-second 720p video with ${VIDEO_MODEL}. Videos take about a minute to render.`,
      target: { item_id: plan.id, revision: 1 },
      accepted_answers: ["approve", "reject"],
    });
    if (decision.kind === "approval" && decision.decision === "reject") {
      rt.push(
        textMessage(
          "No problem. Nothing was generated and no credits were used. Tell me what to change, for example a shorter clip or a cheaper model.",
        ),
      );
      rt.finish({ finalArtifactIds: [], costUsd: 0 });
      return;
    }
    const op = operation("generation", "Generating video", 100);
    rt.push(op);
    const ticks = [8, 21, 37, 52, 68, 81, 93];
    for (const pct of ticks) {
      await rt.wait(1300);
      rt.patch<AgentOperation>(op.id, (o) => {
        o.progress = { completed: pct, total: 100, message: `Rendering · ${pct}%` };
      });
    }
    await rt.wait(1200);
    const art = mediaArtifact("video", fromImage ? MEDIA.animated : MEDIA.waves, op.id, {
      model: VIDEO_MODEL,
      duration_s: 5,
    });
    rt.update((r) => {
      r.output.push(art);
      const o = r.output.find((x) => x.id === op.id) as AgentOperation;
      o.artifact_ids.push(art.id);
      o.status = "completed";
      o.progress = { completed: 100, total: 100, message: "Done" };
    });
    rt.push(
      textMessage(
        fromImage
          ? "Your image is now a 5-second clip. Want different motion, like a slow zoom or a pan? Just say so."
          : "Here's your 5-second clip. I can make a longer or vertical version if you need one.",
      ),
    );
    rt.finish({ finalArtifactIds: [art.id], costUsd: VIDEO_COST });
  };
}

// ---- 4. edit an attachment or an earlier result -----------------------------------------

export function editScenario(): Scenario {
  return async (rt) => {
    rt.begin();
    await rt.wait(400);
    await understand(rt, "Looking at your image");
    rt.push(
      planMessage("Plan", [
        "Separate the subject from the background",
        `Use ${EDIT_MODEL} to place it in the new scene`,
        "Match lighting and shadows",
      ]),
    );
    await rt.wait(500);
    await chooseModel(rt, EDIT_MODEL);
    const made = await generateImages(rt, [MEDIA.edit], { label: "Editing your image", model: EDIT_MODEL });
    rt.push(
      textMessage(
        "Done. Your original is on the left and the edit is on the right. Ask for another tweak, or **Animate this**.",
      ),
    );
    rt.finish({ finalArtifactIds: made.map((a) => a.id), costUsd: EDIT_COST });
  };
}

// ---- 5. a step fails -------------------------------------------------------------------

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
