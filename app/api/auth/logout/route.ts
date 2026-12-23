import { requireUser, signOut } from "@/lib/auth/session";
import { crossSiteError, jsonError } from "@/lib/http";

/** Cancels this browser's session. Other devices stay signed in. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  if (user.username === null) return jsonError("You're not signed in.", 401, "signed_out");
  await signOut();
  // Also drops pictures the browser kept, for the next person who uses it.
  return Response.json({ ok: true }, { headers: { "Clear-Site-Data": '"cache"' } });
}
