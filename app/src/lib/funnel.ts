import "server-only";
import { listMedia, listViews, type IgMedia } from "./instagram";
import { db } from "./supabase/admin";
import { dayOf, lastDays } from "./days";
import { buildFunnels, type Funnel, type FunnelEvent } from "./funnel-shape";
import { viewsPerDay } from "./view-days";
import { viewsNights } from "./view-nights";
import type { Automation } from "./types";

const TYPES = ["keyword_matched", "opened", "follow_confirmed", "email_collected", "newsletter_optin", "link_clicked"];
const PAGE = 1000; // Supabase gives at most this many rows at once
const AT_ONCE = 8;

async function events(ids: string[]) {
  type Row = FunnelEvent & { automation_id: string };
  const page = async (n: number) => {
    const { data, error } = await db().from("events").select("type, media_id, run_id, contact_id, automation_id, created_at").in("automation_id", ids).in("type", TYPES).order("id", { ascending: true }).range(n * PAGE, (n + 1) * PAGE - 1);
    if (error) throw new Error(error.message);
    return (data || []) as Row[];
  };
  const out = await page(0);
  // More than one page: several at the same time, until one isn't full.
  for (let n = 1, full = out.length === PAGE; full; n += AT_ONCE) {
    const pages = await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => page(n + i)));
    for (const rows of pages) for (const row of rows) out.push(row);
    full = pages[AT_ONCE - 1].length === PAGE;
  }
  return out;
}

export type FunnelData = { id: string; name: string; active: boolean; funnels: Funnel[]; comment: boolean };
export type FunnelPost = { title: string; image: string | null; permalink: string | null };
export type FunnelSet = { automations: FunnelData[]; posts: Record<string, FunnelPost>; /** The days of `daily` in each funnel. */ days: string[] };

/** Funnels of these automations, since the start. perDay: also per day, for the chart on the results page. */
export async function loadFunnels(list: Automation[], perDay = false): Promise<FunnelSet> {
  if (!list.length) return { automations: [], posts: {}, days: [] };
  const days = perDay ? lastDays() : [];
  const [all, media, views, nights] = await Promise.all([
    events(list.map((a) => a.id)),
    listMedia(50).catch(() => [] as IgMedia[]),
    listViews(50).catch(() => null),
    perDay ? viewsNights().catch(() => []) : [],
  ]);
  const viewDays = viewsPerDay(nights, views, Object.fromEntries(media.map((m) => [m.id, dayOf(m.timestamp)])), days);
  const automations = list.map((a) => ({
    id: a.id, name: a.name, active: a.active, comment: a.trigger_type === "comment",
    funnels: buildFunnels(a, all.filter((e) => e.automation_id === a.id), views, media.map((m) => m.id), days, viewDays),
  }));
  const posts: Record<string, FunnelPost> = {};
  for (const key of new Set(automations.flatMap((a) => a.funnels.map((f) => f.key)).filter(Boolean))) {
    const m = media.find((x) => x.id === key);
    const line = (m?.caption || "").trim().split("\n")[0].trim();
    const kind = !m ? "Older post" : m.media_product_type === "REELS" ? "Reel" : "Post";
    posts[key] = { title: line || kind, image: m ? m.thumbnail_url || m.media_url || null : null, permalink: m?.permalink ?? null };
  }
  return { automations, posts, days };
}
