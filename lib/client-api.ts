// Browser-side calls to our own API. The browser never talks to fal.
import type { AgentAnswer, AgentResponseView } from "./agent/types";
import { SIGNED_IN_HEADER, mediaUrl } from "./api-types";
import type {
  ApiErrorBody,
  AttachmentDTO,
  ChatRequestBody,
  ChatResponseBody,
  ConfigDTO,
  ConversationDTO,
  ConversationSummaryDTO,
  ImageDTO,
  ImagesDTO,
} from "./api-types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /** Set when the server saved the failed message to a chat. */
    readonly saved?: { conversationId: string; turnId: string },
  ) {
    super(message);
  }
}

let openedAs: string | null = null;

/** Tells the server whose page this is, so it says when that session has ended. */
export function setAccount(username: string | null) {
  openedAs = username;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (openedAs !== null) headers.set(SIGNED_IN_HEADER, openedAs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new ApiError("Couldn't reach the app server. Is it still running?", 0, "network");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error, code, conversationId, turnId } = body as Partial<ApiErrorBody>;
    if (code === "signed_out") goToSignIn();
    throw new ApiError(
      error ?? `Request failed (${res.status})`,
      res.status,
      code,
      conversationId && turnId ? { conversationId, turnId } : undefined,
    );
  }
  return body as T;
}

/** A full page load, so nothing from the old session stays on screen. */
export function goToSignIn() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose
  window.location.assign("/login");
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  config: () => call<ConfigDTO>("/api/config"),
  signIn: (username: string, password: string) =>
    call<{ ok: true }>("/api/auth/login", json({ username, password })),
  signOut: () => call<{ ok: true }>("/api/auth/logout", { method: "POST" }),
  conversations: () => call<ConversationSummaryDTO[]>("/api/conversations"),
  conversation: (id: string) => call<ConversationDTO>(`/api/conversations/${id}`),
  /** The newest pictures, or the ones after `last`. */
  images: (last?: ImageDTO) => {
    const query = last ? `?${new URLSearchParams({ createdAt: String(last.createdAt), id: last.id })}` : "";
    return call<ImagesDTO>(`/api/images${query}`);
  },
  rename: (id: string, title: string) =>
    call<{ ok: true }>(`/api/conversations/${id}`, { ...json({ title }), method: "PATCH" }),
  remove: (id: string) => call<{ ok: true }>(`/api/conversations/${id}`, { method: "DELETE" }),
  removePicture: async (id: string) => {
    try {
      await call<{ ok: true }>(mediaUrl(id), { method: "DELETE" });
    } catch (err) {
      // Already gone, for example deleted in another tab.
      if (!(err instanceof ApiError && err.status === 404)) throw err;
    }
  },
  chat: (body: ChatRequestBody) => call<ChatResponseBody>("/api/chat", json(body)),
  answer: (responseId: string, inputRequestId: string, answer: AgentAnswer) =>
    call<{ snapshot: AgentResponseView }>(
      `/api/responses/${responseId}/answer`,
      json({ inputRequestId, answer, idempotencyKey: crypto.randomUUID() }),
    ),
  cancel: (responseId: string) =>
    call<{ snapshot: AgentResponseView | null }>(`/api/responses/${responseId}/cancel`, {
      method: "POST",
    }),
  cost: (responseId: string) => call<{ costUsd: number | null }>(`/api/responses/${responseId}/cost`),
  uploadFile: async (file: File): Promise<AttachmentDTO> => {
    const form = new FormData();
    form.append("file", file);
    const r = await call<UploadResult>("/api/uploads", { method: "POST", body: form });
    return toAttachment(r);
  },
  uploadUrl: async (url: string): Promise<AttachmentDTO> =>
    toAttachment(await call<UploadResult>("/api/uploads", json({ url }))),
};

interface UploadResult {
  attachmentId: string;
  kind: AttachmentDTO["kind"];
  previewUrl: string;
  mimeType: string | null;
  name: string | null;
}

function toAttachment(r: UploadResult): AttachmentDTO {
  return { id: r.attachmentId, kind: r.kind, previewUrl: r.previewUrl, mimeType: r.mimeType, name: r.name };
}
