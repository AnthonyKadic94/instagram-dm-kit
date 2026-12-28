import { withAccount } from "@/lib/account-scope";
import { accounts } from "@/lib/accounts";
import { getOwnerEmail } from "@/lib/auth";
import { getMe } from "@/lib/instagram";

/**
 * The profile picture of an Instagram account in this app. Asked for by the picture itself, so no page has to wait for Instagram.
 * Instagram's own links expire, so this always leads to a new one. /api/* is public in proxy.ts, so the owner check happens here.
 */
export async function GET(req: Request) {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  const known = (await accounts()).some((a) => a.id === id);
  const me = known ? await withAccount(id, getMe).catch(() => null) : null;
  if (!me?.profile_picture_url?.startsWith("https://")) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(null, { status: 302, headers: { Location: me.profile_picture_url, "Cache-Control": "private, max-age=600" } });
}
