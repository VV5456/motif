import type { AgentRequest } from "../types";
import {
  clarifyScenario,
  editScenario,
  failScenario,
  imageScenario,
  videoScenario,
} from "./scenarios";
import type { Scenario } from "./runtime";

export type ScenarioName = "image" | "clarify" | "video" | "edit" | "fail";

const VIDEO_WORDS = /\b(video|videos|animate|animated|animation|clip|reel|motion|movie)\b/i;
const VAGUE_WORDS =
  /\b(something|anything|some ideas?|not sure|surprise me|for my (brand|business|shop|store|bakery|cafe|page|company)|my \w+'s (instagram|feed|page))\b/i;

/** Text plus whether the turn carries an attachment or an earlier result. */
export function describeRequest(req: AgentRequest) {
  if (typeof req.input === "string") return { text: req.input, hasImageInput: false };
  const content = req.input[0].content;
  const text = content
    .map((c) => (c.type === "input_text" ? c.text : ""))
    .join(" ")
    .trim();
  const hasImageInput = content.some(
    (c) => c.type === "input_image" || c.type === "input_file" || c.type === "fal.input_artifact",
  );
  return { text, hasImageInput };
}

/**
 * Router order (agreed with product): fail → video words → attachment/artifact → vague → image.
 * Video beats edit so "Animate this" on a result goes to the approval + video flow.
 * `retryOfFailure` lets Retry succeed after a scripted failure, so the demo isn't a dead end.
 */
export function routeScenario(
  req: AgentRequest,
  opts: { retryOfFailure: boolean },
): { name: ScenarioName; scenario: Scenario } {
  const { text, hasImageInput } = describeRequest(req);
  if (/\bfail\b/i.test(text) && !opts.retryOfFailure) {
    return { name: "fail", scenario: failScenario() };
  }
  if (VIDEO_WORDS.test(text)) return { name: "video", scenario: videoScenario(hasImageInput) };
  if (hasImageInput) return { name: "edit", scenario: editScenario() };
  if (VAGUE_WORDS.test(text)) return { name: "clarify", scenario: clarifyScenario() };
  return { name: "image", scenario: imageScenario(text) };
}
