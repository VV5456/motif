import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "../db";
import { addSession, findUser, hasUsers, removeSession, sessionUser } from "../db/accounts";
import { jsonError } from "../http";
import { hashPassword, verifyPassword } from "./password";

const COOKIE = "motif_session";
const SESSION_DAYS = 14;

/** Who is making a request. Always worked out on the server, never taken from what the browser says. */
export interface CurrentUser {
  id: string;
  /** Null when the app has no accounts, so nobody has to sign in. */
  username: string | null;
  sessionHash: string | null;
}

/** Owns everything made while the app has no accounts. The first account takes it over. */
export const GUEST_ID = "guest";
const GUEST: CurrentUser = { id: GUEST_ID, username: null, sessionHash: null };

/** Only this hash is stored, so a copied database can't be used to sign in. */
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function userForSession(sessionHash: string): CurrentUser | null {
  const row = sessionUser(db(), sessionHash);
  return row ? { id: row.id, username: row.username, sessionHash } : null;
}

export async function currentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  const user = token ? userForSession(hashToken(token)) : null;
  return user ?? (hasUsers(db()) ? null : GUEST);
}

/** The one sign-in check for API routes: the user, or the 401 response to return. */
export async function requireUser(): Promise<CurrentUser | Response> {
  return (await currentUser()) ?? jsonError("Sign in to continue.", 401, "signed_out");
}

/** The same check for pages. */
export async function requirePageUser(): Promise<CurrentUser> {
  return (await currentUser()) ?? redirect("/login");
}

/** Looks again, for connections that stay open after the first check. */
export function stillSignedIn(user: CurrentUser): boolean {
  return user.sessionHash ? !!userForSession(user.sessionHash) : !hasUsers(db());
}

let decoy: Promise<string> | undefined;

/** Checks the password and starts a session. False if the username or password is wrong. */
export async function signIn(request: Request, username: string, password: string): Promise<boolean> {
  const user = findUser(db(), username);
  // An unknown username does the same work, so timing doesn't show which usernames exist.
  const stored = user?.password_hash ?? (await (decoy ??= hashPassword(randomBytes(16).toString("hex"))));
  const correct = await verifyPassword(password, stored);
  if (!user || !correct) return false;

  const token = randomBytes(32).toString("base64url");
  const seconds = SESSION_DAYS * 24 * 60 * 60;
  addSession(db(), { tokenHash: hashToken(token), userId: user.id, expiresAt: Date.now() + seconds * 1000 });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(request),
    path: "/",
    maxAge: seconds,
  });
  return true;
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) removeSession(db(), hashToken(token));
  jar.delete(COOKIE);
}

/** A host usually ends HTTPS in front of the app and says so in this header. */
function isHttps(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  return (forwarded ?? new URL(request.url).protocol.replace(":", "")) === "https";
}
