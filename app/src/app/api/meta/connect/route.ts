import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getOwnerEmail } from "@/lib/auth";
import { canConnect, loginUrl } from "@/lib/connect";

/** Owner only: opens Meta's login window to connect Instagram. */
export async function GET(req: Request) {
  if (!(await getOwnerEmail())) return NextResponse.redirect(new URL("/login", req.url));
  if (!canConnect()) return NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent("The Meta app isn't set up yet.")}`, req.url));
  const state = randomBytes(24).toString("hex") + (new URL(req.url).searchParams.has("add") ? "-add" : "");
  const res = NextResponse.redirect(loginUrl(state));
  // "lax" so the cookie comes back when Meta redirects here
  res.cookies.set("ig_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 900, path: "/api/meta" });
  return res;
}
