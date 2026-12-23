import "server-only";

/** Recent times by key, in memory: there is one server, and these limits are short. */
const globalForLimits = globalThis as unknown as { __recent?: Map<string, number[]> };
const recent: Map<string, number[]> = (globalForLimits.__recent ??= new Map());

const MINUTE = 60_000;
const MAX_WRONG = 5;
const WRONG_PASSWORD_WAIT = 15 * MINUTE;

function inWindow(key: string, windowMs: number): number[] {
  const times = (recent.get(key) ?? []).filter((t) => t > Date.now() - windowMs);
  if (times.length > 0) recent.set(key, times);
  else recent.delete(key);
  return times;
}

/** Counts one use. Returns null if it's allowed, or how many seconds to wait. */
function count(key: string, max: number, windowMs: number): number | null {
  const times = inWindow(key, windowMs);
  if (times.length >= max) return Math.max(1, Math.ceil((times[0] + windowMs - Date.now()) / 1000));
  recent.set(key, [...times, Date.now()]);
  return null;
}

/** Messages and answers share this, because either can start an image. */
export const countMessage = (userId: string) => count(`message:${userId}`, 10, MINUTE);

export const countUpload = (userId: string) => count(`upload:${userId}`, 20, MINUTE);

/**
 * Call before checking a password, and `signInWorked` if it was right. Wrong ones are counted by
 * username and address together, so a stranger can't lock someone else out. The cap on everyone's
 * tries is there because checking a password is slow on purpose.
 */
export function countSignIn(username: string, address: string): number | null {
  forgetOldSignIns();
  const key = signInKey(username, address);
  const wait = count(key, MAX_WRONG, WRONG_PASSWORD_WAIT) ?? count("sign-in", 60, MINUTE);
  if (wait !== null) return wait;
  // The full wait starts at the last allowed try, not the first.
  if (inWindow(key, WRONG_PASSWORD_WAIT).length === MAX_WRONG) recent.set(key, Array(MAX_WRONG).fill(Date.now()));
  return null;
}

export function signInWorked(username: string, address: string): void {
  recent.delete(signInKey(username, address));
}

const signInKey = (username: string, address: string) => `sign-in:${username.toLowerCase()}:${address}`;

/** Usernames are whatever a stranger types, so old ones can't be left to pile up. */
function forgetOldSignIns() {
  if (recent.size < 1_000) return;
  for (const key of recent.keys()) if (key.startsWith("sign-in:")) inWindow(key, WRONG_PASSWORD_WAIT);
}

/** The visitor's address. A proxy adds the one it saw at the end; anything before that could be made up. */
export function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}
