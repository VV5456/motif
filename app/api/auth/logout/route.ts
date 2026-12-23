import { requireUser, signOut } from "@/lib/auth/session";
import { crossSiteError } from "@/lib/http";

/** Cancels this browser's session. Other devices stay signed in. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const user = await requireUser();
  if (user instanceof Response) return user;
  await signOut();
  return Response.json({ ok: true });
}
