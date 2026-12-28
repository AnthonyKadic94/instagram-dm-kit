import { withAccount } from "@/lib/account-scope";
import { accounts } from "@/lib/accounts";
import { getMeFresh, isTemporary } from "@/lib/instagram";
import { db } from "@/lib/supabase/admin";
import { parseSignedRequest } from "@/lib/meta-signed-request";

/** Meta "Deauthorize callback": called if the business account removes the app. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => new FormData());
  const data = parseSignedRequest(String(form.get("signed_request") || ""));
  if (!data) return new Response("Invalid signed_request", { status: 400 });
  const list = await accounts();
  const named = list.filter((a) => a.igUserId === String(data.user_id));
  // Meta may name the person instead of the Instagram account. Then ask Instagram which accounts no longer let us in: anybody on
  // Facebook can add and remove this app for themselves, and that must not switch off the owner's.
  for (const a of named.length ? named : list) {
    await withAccount(a.id, async () => {
      const gone = named.length || (await getMeFresh().then(() => false, (e) => !isTemporary(e)));
      if (gone) await db().from("settings").update({ access_token: null, global_pause: true }).eq("id", 1);
    });
  }
  return new Response("OK");
}
