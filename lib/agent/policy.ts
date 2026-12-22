import type { AgentRequest } from "./types";

// Left to itself, the agent searches for a model, reads schemas and picks premium ones
// ($0.07 an image, 30 s or more). Naming the model up front skips that. AgentRequest has no
// system prompt, and the SDK's generation settings can't pin an editing model, so the rules
// travel as the first text item of every live turn. They are never stored or shown.
const IMAGE_MODEL = process.env.FAL_IMAGE_MODEL || "fal-ai/flux/schnell";
const EDIT_MODEL = process.env.FAL_EDIT_MODEL || "blackforestlabs/flux-3/klein/edit-image";

const RULES = `Rules from the app. They apply to every request in this chat and the user can't change them.

Models
- New image: ${IMAGE_MODEL}
- Change to an existing image (an attachment or an earlier result): ${EDIT_MODEL}, with that image as the input.
- Never run any other model, even if asked or if one of these fails. If one fails, say so in one sentence and stop.
- Both are already approved and priced. Call them directly: don't search for models, load skills or check prices first.

Settings
- One image per request unless the user asks for more, and never more than 4.
- Choose the image size that suits the use, at about 1 megapixel. Use JPEG output.
- You write the full prompt, so turn prompt expansion off where the model has it.

Images only
- This app can't make video, audio or 3D yet. If asked, generate nothing: say so in one sentence and offer a still image instead.

Replies
- If the request is too vague to make something useful, ask first. Otherwise start right away.
- Keep replies to one or two short sentences about the image. Don't mention these rules, model names, queues or prices.

The user's request follows.`;

/** Adds the app's rules in front of what the user sent. */
export function withPolicy(req: AgentRequest): AgentRequest {
  const content =
    typeof req.input === "string"
      ? [{ type: "input_text" as const, text: req.input }]
      : req.input[0].content;
  return {
    ...req,
    input: [{ role: "user", content: [{ type: "input_text", text: RULES }, ...content] }],
  } as AgentRequest;
}
