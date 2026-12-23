import { requireUser } from "@/lib/auth/session";
import { configFor } from "@/lib/config";

/** Tells the UI who is signed in, and what they can make. */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  return Response.json(configFor(user, request.headers));
}
