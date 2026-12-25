import { getOwnerEmail } from "@/lib/auth";
import { runHealth } from "@/lib/health";

export const maxDuration = 30;

/** Health report for the dashboard. /api/* is public in proxy.ts, so the owner check happens here. */
export async function GET() {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });
  return Response.json(await runHealth(), { headers: { "Cache-Control": "no-store" } });
}
