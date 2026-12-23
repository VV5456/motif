import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { SIGNED_IN_HEADER } from "../api-types";
import { db } from "../db";
import { addSession, findUser, removeSession, sessionUser } from "../db/accounts";
import { VISITOR_PREFIX, moveToAccount } from "../db/guests";
import { jsonError } from "../http";
import { hashPassword, verifyPassword } from "./password";

const COOKIE = "motif_session";
const SESSION_DAYS = 14;
const VISITOR_COOKIE = "motif_visitor";
const VISITOR_DAYS = 30;

/** Who is making a request. Always worked out on the server, never taken from what the browser says. */
export interface CurrentUser {
  id: string;
  /** Null for a visitor who hasn't signed in. */
  username: string | null;
  sessionHash: string | null;
}

/** A visitor who has made nothing yet. Never owns anything. */
const NEW_VISITOR: CurrentUser = { id: `${VISITOR_PREFIX}new`, username: null, sessionHash: null };

/** Only this hash is stored, so a copied database can't be used to sign in. */
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function userForSession(sessionHash: string): CurrentUser | null {
  const row = sessionUser(db(), sessionHash);
  return row ? { id: row.id, username: row.username, sessionHash } : null;
}

const visitorId = (token: string) => `${VISITOR_PREFIX}${hashToken(token).slice(0, 32)}`;

const visitor = (token: string): CurrentUser => ({ id: visitorId(token), username: null, sessionHash: null });

/** The signed-in user, or else the visitor. */
export async function currentUser(): Promise<CurrentUser> {
  const jar = await cookies();
  const session = jar.get(COOKIE)?.value;
  const user = session ? userForSession(hashToken(session)) : null;
  if (user) return user;
  const token = jar.get(VISITOR_COOKIE)?.value;
  return token ? visitor(token) : NEW_VISITOR;
}

/**
 * The one check for API routes: who this is, or the 401 response to return. A page that was opened
 * while signed in says as whom, so when that session ends it goes to the sign-in page and doesn't
 * carry on as a visitor or as another account. The header can only refuse access, never give it.
 */
export async function requireUser(): Promise<CurrentUser | Response> {
  const user = await currentUser();
  const openedAs = (await headers()).get(SIGNED_IN_HEADER);
  if (openedAs !== null && openedAs !== user.username) {
    return jsonError("Sign in to continue.", 401, "signed_out");
  }
  return user;
}

/** Gives a new visitor an identity of their own, just before they make something. */
export async function rememberVisitor(request: Request, user: CurrentUser): Promise<CurrentUser> {
  if (user.id !== NEW_VISITOR.id) return user;
  const token = randomBytes(32).toString("base64url");
  await setCookie(request, VISITOR_COOKIE, token, VISITOR_DAYS * 24 * 60 * 60);
  return visitor(token);
}

/** Moves what someone made as a visitor into their account. Does nothing if there isn't any. */
export async function bringVisitorChats(user: CurrentUser): Promise<void> {
  const jar = await cookies();
  const token = jar.get(VISITOR_COOKIE)?.value;
  if (!token || user.username === null) return;
  if (!moveToAccount(db(), visitorId(token), user.id)) jar.delete(VISITOR_COOKIE);
}

/** Looks again, for connections that stay open after the first check. */
export function stillSignedIn(user: CurrentUser): boolean {
  return user.sessionHash === null || !!userForSession(user.sessionHash);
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
  await setCookie(request, COOKIE, token, seconds);
  await bringVisitorChats({ id: user.id, username: user.username, sessionHash: hashToken(token) });
  return true;
}

async function setCookie(request: Request, name: string, value: string, seconds: number) {
  (await cookies()).set(name, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(request),
    path: "/",
    maxAge: seconds,
  });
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
