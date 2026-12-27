import { cookies } from "next/headers";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getOwnerEmail } from "@/lib/auth";
import { chooseAccount } from "@/lib/choose-account";
import { finishConnect } from "@/lib/connect";
import { IG_CACHE_TAG } from "@/lib/instagram";

/** Meta sends the owner back here after the login window. */
export async function GET(req: Request) {
  const back = (q: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/settings?${new URLSearchParams(q)}`, req.url));
    res.cookies.set("ig_state", "", { maxAge: 0, path: "/api/meta" });
    return res;
  };
  if (!(await getOwnerEmail())) return NextResponse.redirect(new URL("/login", req.url));
  const p = new URL(req.url).searchParams;
  const expected = (await cookies()).get("ig_state")?.value;
  if (!expected || p.get("state") !== expected) return back({ error: "The login took too long or was opened twice. Click “Connect Instagram” again." });
  const code = p.get("code");
  if (!code) return back({ error: p.get("error_description") || "Instagram wasn't connected. Click “Connect Instagram” to try again." });
  const more: Record<string, string> = {};
  try {
    const add = expected.endsWith("-add");
    await chooseAccount((await finishConnect(code, add)).account);
    if (add) more.added = "1"; // shows the last step
  } catch (e) {
    return back({ error: `Instagram wasn't connected: ${e instanceof Error ? e.message : e}` });
  }
  revalidateTag(IG_CACHE_TAG, { expire: 0 });
  return back({ saved: "1", subscribed: "1", ...more });
}
