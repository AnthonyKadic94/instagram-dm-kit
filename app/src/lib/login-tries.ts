import "server-only";
import { createHmac } from "node:crypto";
import { isIPv6 } from "node:net";
import { headers } from "next/headers";
import { withAccount } from "./account-scope";
import { db } from "./supabase/admin";

/**
 * Stops somebody who keeps guessing the password or the code. Counted per internet connection and not for the whole app: otherwise a
 * stranger could lock the owner out by guessing wrong on purpose. Kept in `events`, because the app runs on many computers at once.
 */
export const TYPE = "login_try"; // { who }
const MOST = 10;
const WITHIN = 15 * 60_000;

type Kind = "password" | "code"; // apart: whoever has the password could otherwise start over with the code each time
/** Where the visitor comes from, unreadable: an internet address is personal data. Someone at home has a whole block of IPv6 addresses. */
export function whoIs(address: string, kind: Kind) {
  const ip = address.split(",")[0].trim();
  return createHmac("sha256", process.env.SUPABASE_SECRET_KEY || "").update(`${kind}:${isIPv6(ip) && !ip.includes(".") ? block(ip) : ip}`).digest("hex").slice(0, 32);
}
/** The first half of an IPv6 address, written in full. */
function block(ip: string) {
  const [start, end] = ip.split("::").map((s) => s.split(":").filter(Boolean));
  const all = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end] : start;
  return all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":");
}

async function count(who: string) {
  const since = new Date(Date.now() - WITHIN).toISOString();
  const { count: n } = await db().from("events").select("id", { count: "exact", head: true }).eq("type", TYPE).contains("meta", { who }).gte("created_at", since);
  return n ?? 0;
}

/**
 * Call before looking at a password or code. It counts first and looks later, so a hundred tries at the same moment don't slip through.
 * Null = too many tries. Otherwise: call it when the try was right, then the wrong ones before it are forgotten.
 */
export async function loginTry(kind: Kind, address?: string): Promise<(() => Promise<void>) | null> {
  const who = whoIs(address ?? (await headers()).get("x-forwarded-for") ?? "", kind);
  return withAccount(1, async () => {
    if ((await count(who)) >= MOST) return null; // nothing is saved, so this can't fill the database
    await db().from("events").insert({ type: TYPE, meta: { who } });
    if ((await count(who)) > MOST) return null;
    return () => withAccount(1, async () => {
      await db().from("events").delete().eq("type", TYPE).contains("meta", { who });
      await db().from("events").delete().eq("type", TYPE).lt("created_at", new Date(Date.now() - 86400_000).toISOString());
    });
  });
}
