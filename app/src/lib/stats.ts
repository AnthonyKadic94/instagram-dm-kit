import "server-only";
import { db } from "./supabase/admin";

export type Totals = Record<string, number>;

export async function perMedia(days = 3650) {
  const { data } = await db().rpc("stats_media", { days });
  const map = new Map<string, Totals>();
  for (const r of (data || []) as { media_id: string; type: string; n: number }[]) {
    const t = map.get(r.media_id) || {};
    t[r.type] = Number(r.n);
    map.set(r.media_id, t);
  }
  return map;
}

/** It has started at least one conversation, so there are results to see. Turning it off later doesn't change that. */
export const ran = (s?: Record<string, number | string> | null) => Number(s?.triggered || 0) > 0;

export async function perAutomation() {
  const { data } = await db().from("automation_stats").select("*");
  return new Map(((data || []) as Record<string, number | string>[]).map((r) => [String(r.automation_id), r]));
}

export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
