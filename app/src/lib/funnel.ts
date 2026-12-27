import "server-only";
import { listMedia, listViews, type IgMedia } from "./instagram";
import { db } from "./supabase/admin";
import { dayOf, lastDays } from "./days";
import { buildFunnels, type Funnel, type FunnelEvent } from "./funnel-shape";
import { viewsPerDay } from "./view-days";
import { viewsNights } from "./view-nights";
import { withTriggers } from "./triggers";
import { type Automation } from "./types";

const TYPES = ["keyword_matched", "opened", "follow_confirmed", "email_collected", "newsletter_optin", "link_clicked", "next_tapped"];
const PAGE = 1000; // Supabase gives at most this many rows at once
const AT_ONCE = 8;

async function events(ids: string[]) {
  type Row = FunnelEvent & { automation_id: string };
  const page = async (n: number) => {
    const { data, error } = await db().from("events").select("type, media_id, run_id, contact_id, automation_id, created_at, tap:meta->tap, already:meta->already").in("automation_id", ids).in("type", TYPES).order("id", { ascending: true }).range(n * PAGE, (n + 1) * PAGE - 1);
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

export type FunnelData = { id: string; name: string; active: boolean; funnels: Funnel[]; comment: boolean; /** Works on every post. */ anyPost?: boolean };
export type FunnelPost = { title: string; image: string | null; permalink: string | null };
export type FunnelSet = { automations: FunnelData[]; posts: Record<string, FunnelPost>; /** The days of `daily` in each funnel. */ days: string[]; /** First day the app counted views per day itself (view-days.ts). */ viewsSince?: string | null };

/** Funnels of these automations, since the start and per period. perDay: also per day, for the chart on the results page. */
export async function loadFunnels(given: Automation[], perDay = false): Promise<FunnelSet> {
  if (!given.length) return { automations: [], posts: {}, days: [] };
  const days = lastDays();
  const [list, all, media, views, nights] = await Promise.all([
    withTriggers(db(), given),
    events(given.map((a) => a.id)),
    listMedia(50).catch(() => [] as IgMedia[]),
    listViews(50).catch(() => null),
    viewsNights().catch(() => []),
  ]);
  const posted = Object.fromEntries(media.map((m) => [m.id, dayOf(m.timestamp)]));
  const viewDays = viewsPerDay(nights, views, posted, days);
  const automations = list.map((a) => ({
    id: a.id, name: a.name, active: a.active, comment: a.trigger_type === "comment", anyPost: a.trigger_type === "comment" && !a.media_id,
    funnels: buildFunnels(a, all.filter((e) => e.automation_id === a.id), views, media.map((m) => m.id), days, viewDays, posted)
      .map((f) => (perDay ? f : { ...f, daily: [] })), // the days are only sent along for a chart
  }));
  const posts: Record<string, FunnelPost> = {};
  for (const key of new Set(automations.flatMap((a) => a.funnels.map((f) => f.key)).filter(Boolean))) {
    const m = media.find((x) => x.id === key);
    const line = (m?.caption || "").trim().split("\n")[0].trim();
    const kind = !m ? "Older post" : m.media_product_type === "REELS" ? "Reel" : "Post";
    posts[key] = { title: line || kind, image: m ? m.thumbnail_url || m.media_url || null : null, permalink: m?.permalink ?? null };
  }
  return { automations, posts, days: perDay ? days : [], viewsSince: nights.map((n) => n.day).sort()[0] ?? null };
}
