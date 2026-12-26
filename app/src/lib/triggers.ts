import type { SupabaseClient } from "@supabase/supabase-js";
import type { Starter } from "./clash";
import { TRIGGERS, type Trigger } from "./types";

/**
 * One automation can start in several ways. The first one is its trigger_type (a comment, when that is one of them); the others are
 * kept as one row in `events`, together with the chosen stories, so existing databases need no change. db is passed in: the Claude
 * tools (mcp/server.mts) use this too.
 */
const TYPE = "also_triggers";
/** also = the other ways. stories = only these stories; empty = any story, also the ones still to come. */
export type Extra = { also: Trigger[]; stories: string[] };
const NONE: Extra = { also: [], stories: [] };

/** The other ways and the stories, per automation. */
export async function otherTriggers(db: SupabaseClient, id?: string): Promise<Map<string, Extra>> {
  const all = db.from("events").select("automation_id, meta").eq("type", TYPE);
  const { data, error } = await (id ? all.eq("automation_id", id) : all).order("id", { ascending: true }); // the newest one counts
  if (error) throw new Error(error.message);
  return new Map((data || []).map((r) => [r.automation_id as string, { ...NONE, ...(r.meta as Partial<Extra>) }]));
}
/** Puts them in the automations. */
export const addTriggers = <T extends { id: string }>(list: T[], others: Map<string, Extra>): (T & Extra)[] => list.map((a) => ({ ...a, ...(others.get(a.id) ?? NONE) }));

/** Adds them to automations that were just loaded. */
export async function withTriggers<T extends { id: string }>(db: SupabaseClient, list: T[]): Promise<(T & Extra)[]> {
  return addTriggers(list, list.length ? await otherTriggers(db, list.length === 1 ? list[0].id : undefined) : new Map());
}

/** When the live automations start, to see if two of them would answer the same keyword (clash.ts). */
export async function liveStarters(db: SupabaseClient): Promise<Starter[]> {
  const [{ data, error }, others] = await Promise.all([db.from("automations").select("id, name, trigger_type, keywords, match_mode, media_id").eq("active", true), otherTriggers(db)]);
  if (error) throw new Error(error.message);
  return addTriggers((data || []) as Starter[], others);
}

/** Returns an error text, or null when it worked. */
export async function saveTriggers(db: SupabaseClient, id: string, extra: Extra): Promise<string | null> {
  const { data: old, error } = await db.from("events").select("id").eq("type", TYPE).eq("automation_id", id);
  if (error) return error.message;
  if (extra.also.length || extra.stories.length) {
    const { error: e } = await db.from("events").insert({ type: TYPE, automation_id: id, meta: { also: extra.also, stories: extra.stories } });
    if (e) return e.message;
  }
  if (!old?.length) return null;
  const { error: e } = await db.from("events").delete().in("id", old.map((r) => r.id));
  return e?.message ?? null;
}

/** From what was ticked: the first one and the others, always in the same order and never twice. Stories only count for story replies. */
export function sortTriggers(ticked: unknown[], stories?: unknown): ({ trigger_type: Trigger } & Extra) | null {
  const [first, ...also] = TRIGGERS.filter((t) => ticked.includes(t));
  const chosen = ticked.includes("story_reply") && Array.isArray(stories) ? stories.filter((x): x is string => typeof x === "string" && /^\d{1,30}$/.test(x)) : [];
  return first ? { trigger_type: first, also, stories: [...new Set(chosen)].slice(0, 100) } : null;
}
