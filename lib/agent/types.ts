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

export type AgentMode = "mock" | "live";

/** Our turn lifecycle, stored in SQLite. Broader than the SDK status: adds waiting/interrupted. */
export type TurnStatus =
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";
