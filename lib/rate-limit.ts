import "server-only";
import { createHash } from "node:crypto";

/** Recent times by key, in memory: there is one server, and these limits are short. */
const globalForLimits = globalThis as unknown as { __recent?: Map<string, number[]> };
const recent: Map<string, number[]> = (globalForLimits.__recent ??= new Map());

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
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

/** Visitors are counted by address, because a new visitor identity costs nothing to get. */
export const countVisitorMessage = (address: string) => count(`visitor:${address}`, 10, MINUTE);

/** Tries at free photos, since one that fails isn't used up. Allows for a few failures each. */
export const countFreeTry = (address: string) => count(`free-try:${address}`, 15, DAY);

/** Sample pictures cost nothing to make, but they do take disk space on a public server. */
export const countVisitorSample = (address: string) => count(`visitor-sample:${address}`, 30, DAY);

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

/**
 * Where a request came from. A proxy adds the address it saw at the end; anything before that could
 * be made up. A host that puts the address in a header of its own is named in CLIENT_IP_HEADER, and
 * then nothing else counts, because visitors could send the usual header themselves.
 * One home or office gets a whole block of IPv6 addresses, so those count as one.
 */
export function clientAddress(headers: Headers): string {
  const address = headers.get(process.env.CLIENT_IP_HEADER?.trim() || "x-forwarded-for")?.split(",").at(-1)?.trim().toLowerCase();
  if (!address) return "unknown";
  const v4 = address.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4 || !address.includes(":")) return v4?.[1] ?? address;
  const [start, end] = address.split("::");
  const groups = start.split(":").filter(Boolean);
  if (end !== undefined) {
    const tail = end.split(":").filter(Boolean);
    groups.push(...Array<string>(Math.max(0, 8 - groups.length - tail.length)).fill("0"), ...tail);
  }
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/** What's stored in the database, so it doesn't hold a plain list of visitors' addresses. */
export const addressHash = (headers: Headers) =>
  createHash("sha256").update(clientAddress(headers)).digest("hex");
