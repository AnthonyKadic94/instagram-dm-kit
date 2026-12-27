import { withAccount } from "@/lib/account-scope";
import { accountOfRow } from "@/lib/accounts";
import { db } from "@/lib/supabase/admin";
import { track } from "@/lib/engine-data";
import { simplePage } from "@/lib/simple-page";

/* For links in emails from the time when the app sent newsletters itself. */
const invalid = () => simplePage("Invalid link", "This unsubscribe link is not valid.", 400);
const token = (req: Request) => new URL(req.url).searchParams.get("t")?.match(/^[0-9a-f-]{36}$/i)?.[0];

/** Only asks. Email programs open links by themselves to check them, and nobody should be unsubscribed by that. */
export async function GET(req: Request) {
  return token(req) ? simplePage("Unsubscribe", "Do you want to stop receiving our emails?", 200, "Unsubscribe me") : invalid();
}

/** The button on the page, and the unsubscribe button in Gmail and Apple Mail (RFC 8058). */
export async function POST(req: Request) {
  const t = token(req);
  const account = t ? await accountOfRow("contacts", "unsubscribe_token", t) : null;
  return t && account !== null ? withAccount(account, () => unsubscribe(t)) : invalid();
}

async function unsubscribe(t: string) {
  const { data: c } = await db().from("contacts").select("id").eq("unsubscribe_token", t).maybeSingle();
  if (!c) return invalid();
  await db().from("contacts").update({ newsletter_status: "unsubscribed" }).eq("id", c.id);
  await track("newsletter_unsubscribed", { contact_id: c.id });
  return simplePage("Unsubscribed", "You won't receive our emails anymore. Sorry to see you go!");
}
