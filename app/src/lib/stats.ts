import "server-only";
import { db } from "./supabase/admin";

export type Totals = Record<string, number>;

export async function daily(days = 30) {
  const { data } = await db().rpc("stats_daily", { days });
  const rows = (data || []) as { day: string; type: string; n: number }[];
  const out: { day: string; counts: Totals }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    out.push({ day: d, counts: {} });
  }
  const idx = new Map(out.map((o, i) => [o.day, i]));
  for (const r of rows) {
    const i = idx.get(String(r.day).slice(0, 10));
    if (i !== undefined) out[i].counts[r.type] = Number(r.n);
  }
  return out;
}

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

export async function perAutomation() {
  const { data } = await db().from("automation_stats").select("*");
  return new Map(((data || []) as Record<string, number | string>[]).map((r) => [String(r.automation_id), r]));
}

export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
