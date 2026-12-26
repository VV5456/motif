// Shapes the API returns to the browser. Snapshots stay in the SDK's own types.
import type { AgentMode, AgentResponseView, RefMode, TurnStatus } from "./agent/types";
import type { Shape } from "./shapes";

export interface ConfigDTO {
  /** "mock" means new pictures are samples. */
  mode: AgentMode;
  /** Null when not signed in. */
  username: string | null;
  /** The one real photo a visitor can make. Null when that doesn't apply. */
  freePhoto: FreePhoto | null;
  canAddPhotos: boolean;
}

/**
 * "used" is this browser's own. "shared" means others on the same connection have had all of its
 * photos for today, and "gone" that free photos as a whole have used up their budget.
 */
export type FreePhoto = "available" | "used" | "shared" | "gone";

/** What a visitor is told when there's no free photo for them. */
export const NO_FREE_PHOTO: Record<Exclude<FreePhoto, "available">, string> = {
  used: "Today's free photo has been used. Sign in to make more.",
  shared: "Today's free photos for this connection have been used. Sign in to make your own.",
  gone: "Free photos have run out for now. Sign in to make your own.",
};

/** Names the account a page was opened with, so the page notices when that changes. */
export const SIGNED_IN_HEADER = "x-motif-signed-in";

export type AttachmentKind = "image" | "video" | "url";

export interface AttachmentDTO {
  id: string;
  kind: AttachmentKind;
  previewUrl: string;
  mimeType: string | null;
  name: string | null;
}

/** A reference to an earlier result, sent as fal.input_artifact. */
export interface ArtifactRefDTO {
  falArtifactId: string;
  mediaType: "image" | "video";
  previewUrl: string;
}

export interface TurnDTO {
  id: string;
  status: TurnStatus;
  text: string;
  attachments: AttachmentDTO[];
  artifactRefs: ArtifactRefDTO[];
  /** What the picked results are for. Only means something when there are some. */
  refMode: RefMode;
  /** The shape picked for it. Null is Auto. */
  shape: Shape | null;
  responseId: string | null;
  snapshot: AgentResponseView | null;
  errorMessage: string | null;
  costUsd: number | null;
  createdAt: number;
}

export interface ConversationSummaryDTO {
  id: string;
  title: string;
  updatedAt: number;
  thumbnailUrl: string | null;
  thumbnailKind: "image" | "video" | null;
}

/** A picture on the My images page. */
export interface ImageDTO {
  /** The artifact id, which also addresses the file. */
  id: string;
  conversationId: string;
  /** The chat's title. */
  title: string;
  /** The engine that made it: "mock" means it's a sample. */
  mode: AgentMode;
  createdAt: number;
}

export interface ImagesDTO {
  images: ImageDTO[];
  /** There are older ones to ask for. */
  more: boolean;
}

export interface ConversationDTO {
  /** `mode` is null while nothing has reached an engine, so the chat can still use either. */
  conversation: { id: string; title: string; mode: AgentMode | null; updatedAt: number };
  turns: TurnDTO[];
  /** Ids of results the user deleted. */
  deletedPictures: string[];
}

export interface ChatRequestBody {
  conversationId?: string;
  text: string;
  attachmentIds: string[];
  artifactRefs: string[];
  refMode: RefMode;
  shape: Shape | null;
  /** Asks for another version of a message already sent. */
  again?: boolean;
}

export interface ChatResponseBody {
  conversationId: string;
  turnId: string;
  responseId: string;
  mode: AgentMode;
  snapshot: AgentResponseView;
}

export interface ApiErrorBody {
  error: string;
  code?: string;
  /** Set when the failed turn was saved to a chat. */
  conversationId?: string;
  turnId?: string;
}

/** Saves the file under a readable name instead of opening it. */
export function downloadUrl(id: string): string {
  return `${mediaUrl(id)}?download=1`;
}

/** Media is always addressed through our API by a database id, never by path. */
export function mediaUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}`;
}
