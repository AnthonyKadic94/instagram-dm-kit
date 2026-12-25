import { db } from "@/lib/supabase/admin";
import { parseSignedRequest } from "@/lib/meta-signed-request";

/** Meta "Deauthorize callback": called if the business account removes the app. */
export async function POST(req: Request) {
  const form = await req.formData();
  const data = parseSignedRequest(String(form.get("signed_request") || ""));
  if (!data) return new Response("Invalid signed_request", { status: 400 });
  await db().from("settings").update({ access_token: null, global_pause: true }).eq("id", 1);
  return new Response("OK");
}
