import type { AgentRequest } from "../types";
import {
  clarifyScenario,
  editScenario,
  failScenario,
  imageScenario,
  imagesOnlyScenario,
  referenceScenario,
  seriesScenario,
  unclearFollowUpScenario,
} from "./scenarios";
import type { TurnContext } from "../gateway";
import type { Scenario } from "./runtime";

export type ScenarioName =
  | "image"
  | "clarify"
  | "images-only"
  | "edit"
  | "reference"
  | "series"
  | "unclear-follow-up"
  | "fail";

const VIDEO_WORDS = /\b(videos?|animat(?:e[ds]?|ing|ions?))\b/i;
const VAGUE_WORDS =
  /\b(something|anything|some ideas?|not sure|surprise me|for my (event|brand|business|shop|store|bakery|cafe|page|company)|my \w+'s (instagram|feed|page))\b/i;

const SERIES_WORDS = /\b(then|after that|step by step|campaign|series)\b/i;
/** "make the cup red" or "remove the plate", but not "make a blue car". */
const CHANGE_WORDS =
  /^(?:(?:ok|okay|now|please|and|but|also)[, ]+)*(?:(?:make|turn|give)\s+(?!an?\b|another|some|new|me\b|\d)|(?:change|remove|add|replace|swap|crop|rotate|brighten|darken|recolou?r|move|zoom|keep)\b)/i;
const POINTS_BACK = /\b(same (image|picture|one)|that (image|picture|one)|the (first|second|last) (image|picture|one))\b/i;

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
 * Stands in for the judgement the real agent makes itself.
 * Router order: fail → video words → picked or attached image → change to an earlier image →
 * several pieces → vague → too short to tell → new image.
 * `retryOfFailure` lets Retry succeed after a scripted failure, so the demo isn't a dead end.
 */
export function routeScenario(
  req: AgentRequest,
  opts: { retryOfFailure: boolean } & TurnContext,
): { name: ScenarioName; scenario: Scenario } {
  const { text, hasImageInput } = describeRequest(req);
  if (/\bfail\b/i.test(text) && !opts.retryOfFailure) {
    return { name: "fail", scenario: failScenario() };
  }
  if (VIDEO_WORDS.test(text)) return { name: "images-only", scenario: imagesOnlyScenario() };
  if (opts.refMode === "reference") return { name: "reference", scenario: referenceScenario() };
  if (hasImageInput) return { name: "edit", scenario: editScenario() };
  if (opts.hasEarlierImages && (CHANGE_WORDS.test(text) || POINTS_BACK.test(text))) {
    return { name: "edit", scenario: editScenario({ earlier: true }) };
  }
  if (SERIES_WORDS.test(text)) return { name: "series", scenario: seriesScenario() };
  if (VAGUE_WORDS.test(text) && !opts.again) return { name: "clarify", scenario: clarifyScenario() };
  if (opts.hasEarlierImages && !opts.again && text.split(/\s+/).length <= 2) {
    return { name: "unclear-follow-up", scenario: unclearFollowUpScenario(text) };
  }
  return { name: "image", scenario: imageScenario(text, opts.again) };
}
