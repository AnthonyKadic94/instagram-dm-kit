import { getOwnerEmail } from "@/lib/auth";
import { accounts } from "@/lib/accounts";
import { chooseAccount } from "@/lib/choose-account";

const PAGES = ["/", "/automations", "/posts", "/inbox", "/contacts", "/settings"];

/**
 * The menu with Instagram accounts: a plain link, so the whole app loads again and nothing of the other account stays behind in the
 * page. /api/* is public in proxy.ts, so the owner check happens here. Links from other websites can't switch.
 */
export async function GET(req: Request) {
  if (!(await getOwnerEmail())) return Response.redirect(new URL("/login", req.url), 303);
  const url = new URL(req.url), to = Number(url.searchParams.get("to")), next = url.searchParams.get("next") || "/";
  const from = req.headers.get("sec-fetch-site");
  if ((!from || from === "same-origin") && (await accounts(true)).some((a) => a.id === to)) await chooseAccount(to);
  return new Response(null, { status: 303, headers: { Location: PAGES.includes(next) ? next : "/", "Cache-Control": "no-store" } });
}
