import "server-only";
import { buildActivity, MEASURES, shortTitle, type ActivityEvent, type Source } from "./activity-shape";
import { dayOf, lastDays } from "./days";
import { PERIODS } from "./funnel-shape";
import { listMedia, listViews, type IgMedia } from "./instagram";
import { db } from "./supabase/admin";
import type { Automation } from "./types";
import { viewsPerDay } from "./view-days";
import { viewsNights } from "./view-nights";

const PAGE = 1000; // Supabase gives at most this many rows at once
const AT_ONCE = 8;

/** The longest period the Overview shows. */
const DAYS = PERIODS.find((p) => p.key === "quarter")!.days;

async function events(since: string) {
  const page = async (n: number) => {
    const { data, error } = await db().from("events").select("type, created_at, automation_id, media_id, run_id, contact_id").in("type", MEASURES.flatMap((m) => m.type ?? [])).gte("created_at", since).order("id", { ascending: true }).range(n * PAGE, (n + 1) * PAGE - 1);
    if (error) throw new Error(error.message);
    return (data || []) as ActivityEvent[];
  };
  const out = await page(0);
  for (let n = 1, full = out.length === PAGE; full; n += AT_ONCE) {
    const pages = await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => page(n + i)));
    for (const rows of pages) for (const row of rows) out.push(row);
    full = pages[AT_ONCE - 1].length === PAGE;
  }
  return out;
}

/** Everything in MEASURES per day, per automation and per reel. */
export async function loadActivity(automations: Automation[], archived: Set<string>): Promise<{ days: string[]; sources: Source[] }> {
  const days = lastDays(DAYS);
  const since = new Date(Date.parse(`${days[0]}T00:00:00Z`) - 86_400_000).toISOString(); // a day extra for the time zone; days outside the list are skipped
  const [all, media, live, nights] = await Promise.all([
    events(since),
    listMedia(50).catch(() => [] as IgMedia[]),
    listViews(50).catch(() => null),
    viewsNights().catch(() => []),
  ]);
  const views = viewsPerDay(nights, live, Object.fromEntries(media.map((m) => [m.id, dayOf(m.timestamp)])), days);
  const post = (id: string) => {
    const m = media.find((x) => x.id === id);
    return { title: shortTitle(m?.caption, !m ? "Older post" : m.media_product_type === "REELS" ? "Reel" : "Post"), image: m ? m.thumbnail_url || m.media_url || null : null };
  };
  return { days, sources: buildActivity(all, automations, archived, days, dayOf, post, views) };
}
