import { getGateway } from "@/lib/agent/gateway";

/** Tells the UI whether to show the demo badge. */
export async function GET() {
  return Response.json({ mode: getGateway().mode });
}
