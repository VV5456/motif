import "server-only";

/** Hides the fal key if a message happens to repeat it. */
export function redact(text: string): string {
  const key = process.env.FAL_KEY?.trim();
  if (!key) return text;
  return [key, ...key.split(":")]
    .filter((part) => part.length >= 8)
    .reduce((out, part) => out.replaceAll(part, "[hidden]"), text);
}

/**
 * An error as one short line for the server log. Whole error objects aren't logged, because
 * they can carry the request that failed, with its key and the user's message.
 */
export function describeError(err: unknown): string {
  const { name, status, message } = (err ?? {}) as { name?: string; status?: number; message?: string };
  return redact([name ?? "Error", status, message ?? String(err)].filter(Boolean).join(" ")).slice(0, 500);
}
