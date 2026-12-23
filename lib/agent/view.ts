import type {
  AgentActivity,
  AgentArtifact,
  AgentInputRequest,
  AgentResponse,
  AgentResponseView,
  TurnStatus,
} from "./types";

/**
 * Derives the view fields from `output`, like the SDK's agentResponseView (which isn't
 * exported). Unlike the SDK, the fields are plain enumerable values, so a view survives
 * JSON.stringify over SSE and into SQLite. Safe in the browser and on the server.
 */
export function toView(response: AgentResponse): AgentResponseView {
  const { output, fal } = response;
  const byId = new Map(output.map((item) => [item.id, item]));
  const output_text = output
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content)
    .map((part) => (part.type === "output_text" ? part.text : ""))
    .join("");
  const artifacts = output.filter(
    (item): item is AgentArtifact => item.type === "fal.artifact",
  );
  const final_artifacts = fal.final_artifact_ids
    .map((id) => byId.get(id))
    .filter((item): item is AgentArtifact => item?.type === "fal.artifact");
  const pending_inputs = fal.pending_input_ids
    .map((id) => byId.get(id))
    .filter((item): item is AgentInputRequest => item?.type === "fal.input_request");
  return {
    ...stripView(response),
    output_text,
    artifacts,
    final_artifacts,
    pending_inputs,
  };
}

/** Drops derived fields so only the wire shape is stored or forwarded. */
export function stripView(response: AgentResponse): AgentResponse {
  const { id, status, output, error, usage, fal } = response;
  return { id, status, output, error, usage, fal };
}

/** Same rules as the SDK's isAgentTerminal. */
export function isTerminal(response: AgentResponse): boolean {
  return ["completed", "incomplete", "failed", "cancelled"].includes(response.status);
}

/** Same rules as the SDK's isAgentStopped: the stream ends here. */
export function isStopped(response: AgentResponse): boolean {
  return (
    isTerminal(response) ||
    response.fal.phase === "waiting_for_input" ||
    response.fal.pending_submission !== undefined
  );
}

export function turnStatusFor(response: AgentResponse): TurnStatus {
  switch (response.status) {
    case "completed":
      return "completed";
    // The agent stopped early. Results so far are kept, but it isn't a success.
    case "incomplete":
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return response.fal.phase === "waiting_for_input" ? "waiting" : "running";
  }
}

const NO_CREDITS = /exhausted balance|insufficient (balance|credits?|funds)|out of credits|no credits|top up/i;

/** For anyone using the app, so it says nothing about keys or billing. The server log has the reason. */
export const PAUSED_MESSAGE =
  "Real images aren't available right now. Start a new chat to see sample pictures instead.";

export function isNoCredits(message: string | null | undefined): boolean {
  return !!message && NO_CREDITS.test(message);
}

/** What to tell the user when a run ends without finishing; null if it didn't. */
export function responseError(response: AgentResponse): string | null {
  if (turnStatusFor(response) !== "failed") return null;
  const message = response.error?.message;
  if (isNoCredits(message)) return PAUSED_MESSAGE;
  if (message) return message;
  return response.status === "incomplete"
    ? "The agent stopped before finishing. Anything it made is kept above."
    : "Something went wrong while making this.";
}

/** Per-run cost in USD from the response's own usage block: settled, else estimated. */
export function responseCostUsd(response: AgentResponse): number | null {
  const cost = response.usage?.cost;
  if (!cost) return null;
  return cost.settled ?? cost.estimated ?? cost.reserved ?? null;
}

/** fal's ids for the generations a response started, including ones that were stopped. */
export function generationRequestIds(response: AgentResponse): string[] {
  const ids = new Set<string>();
  for (const item of response.output) {
    const id = item.type === "fal.artifact" ? item.metadata?.request_id : undefined;
    if (typeof id === "string") ids.add(id);
  }
  for (const activity of response.fal.activities ?? []) {
    if (activity.kind !== "tool") continue;
    const id = (activity.output as { requestId?: unknown } | null | undefined)?.requestId;
    if (typeof id === "string") ids.add(id);
  }
  return [...ids];
}

const MODEL_NAMES: Record<string, string> = {
  "fal-ai/flux/schnell": "FLUX schnell",
  "fal-ai/flux/dev": "FLUX dev",
  "google/nano-banana-2.1": "Nano Banana 2.1",
  "openai/gpt-image-2": "GPT Image 2",
};

/** A readable name for the model behind a result. Unknown ids lose only their owner prefix. */
export function modelName(artifact: AgentArtifact): string | null {
  const id = artifact.metadata?.model;
  if (typeof id !== "string") return null;
  return MODEL_NAMES[id.replace(/\/edit$/, "")] ?? id.replace(/^[\w.-]+\/(?=.)/, "");
}

/** Time the agent spent on its tools. Tools that ran side by side count once. */
export function workedMs(activities: AgentActivity[]): number {
  const spans = activities
    .filter((a) => a.ended_at !== undefined)
    .map((a) => [a.started_at, a.ended_at!] as const)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let until = 0;
  for (const [start, end] of spans) {
    total += Math.max(0, end - Math.max(start, until));
    until = Math.max(until, end);
  }
  return total;
}

/** The first file of an artifact, which is the media itself for image and video. */
export function artifactFile(artifact: AgentArtifact) {
  return artifact.files?.find((f) => f.role === "primary") ?? artifact.files?.[0];
}

/** Image or video, from media_type or else the file's MIME type. Null for anything the UI can't show. */
export function artifactMedia(artifact: AgentArtifact): "image" | "video" | null {
  const type = artifact.media_type ?? artifactFile(artifact)?.mime_type?.split("/")[0];
  return type === "image" || type === "video" ? type : null;
}
