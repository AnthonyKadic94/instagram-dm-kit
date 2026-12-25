import { getOwnerEmail } from "@/lib/auth";
import { listMedia } from "@/lib/instagram";

/** The first reel pictures, so the menu can load them ahead. /api/* is public in proxy.ts, so the owner check happens here. */
export async function GET() {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });
  const media = await listMedia(50).catch(() => []);
  return Response.json(media.slice(0, 12).map((m) => m.thumbnail_url || m.media_url).filter(Boolean), { headers: { "Cache-Control": "no-store" } });
}
