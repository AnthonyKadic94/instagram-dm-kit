import { cookies } from "next/headers";
import { getOwnerEmail } from "@/lib/auth";
import { THEME_COOKIE } from "@/lib/theme";

/**
 * Settings > Appearance. Set by the server, because Safari drops cookies set in the page after 7 days. Not a server action:
 * that would load the page again in the middle of the animation. /api/* is public in proxy.ts, so the owner check happens here.
 */
export async function POST(req: Request) {
  if (!(await getOwnerEmail())) return new Response("Unauthorized", { status: 401 });
  const theme = (await req.text()) === "dark" ? "dark" : "light";
  (await cookies()).set(THEME_COOKIE, theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return new Response(null, { status: 204 });
}
