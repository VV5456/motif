// The app speaks the SDK's own types end to end (HLD principle 2).
// Type-only import: nothing here loads the SDK at runtime, so the browser bundle and the
// mock engine never pull in @fal-ai/client.
export type {
  AgentAnswer,
  AgentArtifact,
  AgentBlock,
  AgentFailure,
  AgentInputContent,
  AgentInputRequest,
  AgentMessage,
  AgentOperation,
  AgentOutputItem,
  AgentPlanBlock,
  AgentPlanStep,
  AgentQuestion,
  AgentRequest,
  AgentResponse,
  AgentResponseView,
  AgentStatus,
  AgentText,
} from "@fal-ai/client";
import type { AgentResponse } from "@fal-ai/client";

/** The SDK has this type but doesn't export it. */
export type AgentActivity = NonNullable<AgentResponse["fal"]["activities"]>[number];

export type AgentMode = "mock" | "live";

/** Our turn lifecycle, stored in SQLite. Broader than the SDK status: adds waiting/interrupted. */
export type TurnStatus =
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

/** Why the user picked an earlier result: to change it, or to guide a new image. */
export type RefMode = "edit" | "reference";
