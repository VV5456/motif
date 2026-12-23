import { z } from "zod";
import { signIn } from "@/lib/auth/session";
import { crossSiteError, jsonError, slowDown } from "@/lib/http";
import { clientAddress, countSignIn, signInWorked } from "@/lib/rate-limit";

const Body = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

/** Starts a session. The only route that has to work without one. */
export async function POST(request: Request) {
  const refused = crossSiteError(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Enter your username and password.", 400);
  const { username, password } = parsed.data;
  const address = clientAddress(request.headers);
  const wait = countSignIn(username, address);
  if (wait !== null) return slowDown("Too many tries.", wait);
  const ok = await signIn(request, username, password);
  if (ok) signInWorked(username, address);
  return ok ? Response.json({ ok: true }) : jsonError("That username or password isn't right.", 401, "wrong_login");
}
