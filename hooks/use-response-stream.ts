"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentResponseView } from "@/lib/agent/types";
import { api, goToSignIn } from "@/lib/client-api";

const BACKOFF_MS = [1000, 2000, 4000];

export type StreamState = "idle" | "open" | "reconnecting" | "lost";

export interface StreamEnd {
  status: string;
  error?: string | null;
  costUsd?: number | null;
}

/**
 * Keeps the latest snapshot of one response. A snapshot only replaces the current one
 * if its fal.sequence_number is higher, so late or repeated events can't move the UI
 * backwards. On error it reconnects after 1, 2 and 4 seconds, then reports "lost".
 */
export function useResponseStream(opts: {
  responseId: string | null;
  initial: AgentResponseView | null;
  active: boolean;
  /** Change this number to open the stream again, e.g. after Stop. */
  refresh?: number;
  onEnd: (last: AgentResponseView | null, end: StreamEnd) => void;
}) {
  const { responseId, active, refresh } = opts;
  const [snapshot, setSnapshotState] = useState<AgentResponseView | null>(opts.initial);
  const [state, setState] = useState<StreamState>("idle");
  const [generation, setGeneration] = useState(0);
  const latest = useRef<AgentResponseView | null>(opts.initial);
  const onEndRef = useRef(opts.onEnd);
  useEffect(() => {
    onEndRef.current = opts.onEnd;
  });

  const accept = useCallback((next: AgentResponseView) => {
    const cur = latest.current;
    if (cur && cur.id === next.id && next.fal.sequence_number <= cur.fal.sequence_number) return;
    latest.current = next;
    setSnapshotState(next);
  }, []);

  useEffect(() => {
    if (!responseId || !active) return;
    let source: EventSource | null = null;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      setState(attempt === 0 ? "open" : "reconnecting");
      source = new EventSource(`/api/responses/${responseId}/stream`);
      source.addEventListener("snapshot", (e) => {
        attempt = 0;
        setState("open");
        accept(JSON.parse((e as MessageEvent).data));
      });
      source.addEventListener("end", (e) => {
        const end = JSON.parse((e as MessageEvent).data) as StreamEnd;
        source?.close();
        setState("idle");
        onEndRef.current(latest.current, end);
      });
      // Signed out in another tab. The run itself carries on, and its result is saved.
      source.addEventListener("signed_out", () => {
        source?.close();
        goToSignIn();
      });
      const retry = () => {
        source?.close();
        if (disposed) return;
        // The browser hides why a stream was refused. If it was the sign-in, this goes there.
        api.config().catch(() => {});
        if (attempt >= BACKOFF_MS.length) {
          setState("lost");
          return;
        }
        setState("reconnecting");
        timer = setTimeout(connect, BACKOFF_MS[attempt++]);
      };
      source.addEventListener("stream_error", retry);
      source.onerror = retry;
    };
    connect();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      source?.close();
    };
  }, [responseId, active, generation, refresh, accept]);

  return {
    snapshot,
    state,
    /** Replace from an API response (answer/cancel); still subject to the sequence check. */
    setSnapshot: accept,
    /** Open the stream again, e.g. after answering a question or a lost connection. */
    reopen: useCallback(() => setGeneration((g) => g + 1), []),
  };
}
