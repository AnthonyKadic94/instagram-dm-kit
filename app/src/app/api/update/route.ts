import { getOwnerEmail } from "@/lib/auth";
import { saveLater } from "@/lib/update";

/** "Not now" at an update notice. /api/* is public in proxy.ts, so the owner check happens here. */
export async function POST(req: Request) {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });
  const { later } = (await req.json().catch(() => ({}))) as { later?: unknown };
  if (typeof later !== "string" || !/^[\d.-]{1,20}$/.test(later)) return new Response("Unknown version", { status: 400 });
  await saveLater(later);
  return new Response(null, { status: 204 });
}
