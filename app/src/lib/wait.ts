import type { SupabaseClient } from "@supabase/supabase-js";
import { newestRow, storeRow } from "./stored";

/**
 * How many hours an automation waits before it works again for the same person: one setting for all automations.
 * The engine
 * reads `cooldown_hours` of the automation, so the setting is copied to every automation.
 */
const TYPE = "wait_hours";
const STANDARD = 24;
const MOST = 8760; // a year

export function cleanWait(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.min(MOST, Math.round(n)) : null;
}

/** What was chosen in Settings, or null when nothing was ever chosen. */
export async function savedWait(db: SupabaseClient): Promise<number | null> {
  const row = await newestRow<{ hours?: unknown }>(db, TYPE).catch(() => null);
  return cleanWait(row?.meta?.hours);
}

/** The value for Settings and for new automations. Before the first save: what the newest automation uses. */
export async function waitHours(db: SupabaseClient): Promise<number> {
  const saved = await savedWait(db);
  if (saved !== null) return saved;
  const { data } = await db.from("automations").select("cooldown_hours").order("created_at", { ascending: false }).limit(1);
  return cleanWait(data?.[0]?.cooldown_hours) ?? STANDARD;
}

/** Saves it and copies it to every automation. Returns an error text, or null when it worked. */
export async function saveWait(db: SupabaseClient, hours: number): Promise<string | null> {
  const problem = await storeRow(db, TYPE, { hours });
  if (problem) return problem;
  const { error: copy } = await db.from("automations").update({ cooldown_hours: hours }).neq("cooldown_hours", hours);
  return copy?.message ?? null;
}
