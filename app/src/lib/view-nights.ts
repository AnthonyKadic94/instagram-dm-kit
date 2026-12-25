import "server-only";
import { dayOf } from "./days";
import { fetchViewsNow } from "./instagram";
import { newestRow } from "./stored";
import { db } from "./supabase/admin";
import type { ViewsNight } from "./view-days";

const TYPE = "views_day";

/** Once a day, however often the cron calls it. */
export async function writeViewsDown(): Promise<string> {
  const day = dayOf(Date.now());
  if ((await newestRow<ViewsNight>(db(), TYPE))?.meta?.day === day) return "already done today";
  const views = await fetchViewsNow(50);
  if (!views) return "no permission for views";
  const { error: e } = await db().from("events").insert({ type: TYPE, meta: { day, views } });
  await db().from("events").delete().eq("type", TYPE).lt("created_at", new Date(Date.now() - 400 * 86_400_000).toISOString());
  return e ? `failed: ${e.message}` : "ok";
}

export async function viewsNights(): Promise<ViewsNight[]> {
  const { data } = await db().from("events").select("meta").eq("type", TYPE).order("id", { ascending: false }).limit(400);
  return ((data || []) as { meta: ViewsNight }[]).map((r) => r.meta).filter((m) => m?.day && m.views);
}
