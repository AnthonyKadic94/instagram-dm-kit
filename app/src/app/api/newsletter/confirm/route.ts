import { withAccount } from "@/lib/account-scope";
import { accountOfRow } from "@/lib/accounts";
import { db } from "@/lib/supabase/admin";
import { track } from "@/lib/engine-data";
import { simplePage } from "@/lib/simple-page";

/* For links in emails from the time when the app sent newsletters itself. */
const invalid = () => simplePage("Invalid link", "This confirmation link is not valid.", 400);
const token = (req: Request) => new URL(req.url).searchParams.get("t")?.match(/^[0-9a-f-]{36}$/i)?.[0];

/** Only asks. Email programs open links by themselves to check them, and that is no yes. */
export async function GET(req: Request) {
  return token(req) ? simplePage("One more tap", "Do you want to receive our emails?", 200, "Yes, sign me up") : invalid();
}

export async function POST(req: Request) {
  const t = token(req);
  const account = t ? await accountOfRow("contacts", "unsubscribe_token", t) : null;
  return t && account !== null ? withAccount(account, () => confirm(t)) : invalid();
}

async function confirm(t: string) {
  const { data: c } = await db().from("contacts").select("id, newsletter_status").eq("unsubscribe_token", t).maybeSingle();
  if (!c) return invalid();
  if (c.newsletter_status !== "subscribed") {
    await db().from("contacts").update({ newsletter_status: "subscribed", newsletter_confirmed_at: new Date().toISOString() }).eq("id", c.id);
    await track("newsletter_confirmed", { contact_id: c.id });
  }
  return simplePage("You're in! 🎉", "Your subscription is confirmed. You can unsubscribe at any time from any email.");
}
