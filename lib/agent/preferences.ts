import type { AgentInputContent, AgentRequest } from "./types";

// Left to itself, the agent searches for a model and picks premium ones ($0.07 an image, 30 s or
// more). Naming the model skips that. The SDK's generation settings have no slot for an editing
// model, so the preferences go along with the request as a short note, never stored or shown.
// Keep it a plain preference: fal's content screen blocks text that reads like orders to the agent.
//
// The models our key can run. fal's model list shows others, but running them is refused.
//   New images: fal-ai/flux/schnell, fal-ai/flux/dev, google/nano-banana-2.1, openai/gpt-image-2
//   Edits:      google/nano-banana-2.1/edit, openai/gpt-image-2/edit
const IMAGE_MODEL = process.env.FAL_IMAGE_MODEL || "fal-ai/flux/schnell";
const EDIT_MODEL = process.env.FAL_EDIT_MODEL || "google/nano-banana-2.1/edit";

const NOTE = `Preferences: a still image, one unless I asked for more, at about 1 megapixel. Please use ${IMAGE_MODEL} for a new image, or ${EDIT_MODEL} to change an existing one. If that model isn't available, tell me rather than using another one. If I asked for a video, suggest a still image instead. Please keep your reply to one or two short sentences about the image itself.`;

/** Adds the app's image and model preferences after what the user sent. */
export function withPreferences(req: AgentRequest): AgentRequest {
  const content: AgentInputContent[] =
    typeof req.input === "string" ? [{ type: "input_text", text: req.input }] : req.input[0].content;
  return {
    ...req,
    input: [{ role: "user", content: [...content, { type: "input_text", text: NOTE }] }],
  };
}
