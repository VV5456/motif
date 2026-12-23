import { modeFor } from "@/lib/agent/gateway";
import type { ConfigDTO } from "@/lib/api-types";
import { requireUser } from "@/lib/auth/session";

/** Tells the UI who is signed in, and whether new pictures are samples. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  return Response.json({ mode: modeFor(user), username: user.username } satisfies ConfigDTO);
}
