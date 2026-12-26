import type { Shape } from "../shapes";
import type { TurnContext } from "./gateway";
import type { AgentInputContent, AgentRequest, RefMode } from "./types";

// Left to itself, the agent searches for a model and picks premium ones ($0.07 an image, 30 s or
// more). Naming the model skips that. The SDK's generation settings have no slot for an editing
// model, and the SDK has no system prompt, so the preferences go along with the request as a short note, never stored or shown.
// Keep it a plain preference: fal's content screen blocks text that reads like orders to the agent.
//
// The models our key can run. fal's model list shows others, but running them is refused.
//   New images: fal-ai/flux/schnell, fal-ai/flux/dev, google/nano-banana-2.1, openai/gpt-image-2
//   Edits:      google/nano-banana-2.1/edit, openai/gpt-image-2/edit
const IMAGE_MODEL = process.env.FAL_IMAGE_MODEL || "fal-ai/flux/schnell";
const EDIT_MODEL = process.env.FAL_EDIT_MODEL || "google/nano-banana-2.1/edit";

const MODELS = `Preferences: still images, one unless I asked for more, at about 1 megapixel. Please use ${IMAGE_MODEL} for a new image, or ${EDIT_MODEL} when working from an existing one. If that model isn't available, tell me rather than using another one. If I asked for a video, suggest a still image instead.`;
const ASK =
  "If something essential is missing, like the subject or the exact words to show, please ask me first. Otherwise choose the details yourself.";
const FOLLOW_UP =
  "If my message changes an earlier image, edit the one I mean. If it describes something different, make a new image from scratch. If you can't tell which, please ask me.";
const PICKED: Record<RefMode, string> = {
  edit: "I picked the attached earlier image to edit. Please keep whatever I didn't mention the same.",
  reference:
    "The attached earlier images are references for the subject and style. Please make a new image guided by them.",
};
const AGAIN =
  "I sent this message before and would like to see another version. If it changed an image, please start from the same one as last time, not from the result. My earlier answers still apply, so there's no need to ask again.";
const SEVERAL =
  "If I asked for several connected pieces, start with a short numbered plan, then make them in order, using the earlier ones as references so they match.";
const ONLY_ONE = "Just one new image in total, please, even if I asked for more than one or for several versions.";
const shaped = (shape: Shape) =>
  `I picked the ${shape} shape, so please use it for every picture, even if my message mentions another. There's no need to ask me about shape or size.`;
const REPLY = [
  "When you start an image, please tell me in one short sentence which model you're using and what you're doing with it, like \"I'm using Nano Banana 2.1 to recolor the chair while keeping the original room.\"",
  "Once it's ready, please look at it and tell me in one sentence whether it matches what I asked for, and for an edit, what stayed the same.",
  "No need to mention the price, since the app shows it.",
].join(" ");

/** The note for one message: only the parts that fit where it falls in the chat. */
export function noteFor(context: TurnContext): string {
  const parts = [MODELS, ASK];
  if (context.refMode) parts.push(PICKED[context.refMode]);
  if (context.shape) parts.push(shaped(context.shape));
  if (context.again) parts.push(AGAIN);
  else if (!context.refMode && context.hasEarlierImages) parts.push(FOLLOW_UP);
  parts.push(context.onlyOne ? ONLY_ONE : SEVERAL, REPLY);
  return parts.join(" ");
}

/** Adds the note after what the user sent. */
export function withPreferences(req: AgentRequest, context: TurnContext): AgentRequest {
  const content: AgentInputContent[] =
    typeof req.input === "string" ? [{ type: "input_text", text: req.input }] : req.input[0].content;
  return {
    ...req,
    input: [{ role: "user", content: [...content, { type: "input_text", text: noteFor(context) }] }],
  };
}
