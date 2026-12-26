import type { SupabaseClient } from "@supabase/supabase-js";
import { TRIGGERS, type Trigger } from "./types";

/**
 * One automation can start in several ways. The first one is its trigger_type (a comment, when that is one of them); the others are
 * kept as one row in `events`, so existing databases need no change. db is passed in: the Claude tools (mcp/server.mts) use this too.
 */
const TYPE = "also_triggers";

/** The other ways, per automation. */
export async function otherTriggers(db: SupabaseClient, id?: string): Promise<Map<string, Trigger[]>> {
  const all = db.from("events").select("automation_id, meta").eq("type", TYPE);
  const { data, error } = await (id ? all.eq("automation_id", id) : all).order("id", { ascending: true }); // the newest one counts
  if (error) throw new Error(error.message);
  return new Map((data || []).map((r) => [r.automation_id as string, (r.meta as { also?: Trigger[] })?.also ?? []]));
}

/** Adds them to automations that were just loaded. */
export async function withTriggers<T extends { id: string }>(db: SupabaseClient, list: T[]): Promise<(T & { also: Trigger[] })[]> {
  const others = list.length ? await otherTriggers(db, list.length === 1 ? list[0].id : undefined) : new Map<string, Trigger[]>();
  return list.map((a) => ({ ...a, also: others.get(a.id) ?? [] }));
}

/** Returns an error text, or null when it worked. */
export async function saveTriggers(db: SupabaseClient, id: string, also: Trigger[]): Promise<string | null> {
  const { data: old, error } = await db.from("events").select("id").eq("type", TYPE).eq("automation_id", id);
  if (error) return error.message;
  if (also.length) {
    const { error: e } = await db.from("events").insert({ type: TYPE, automation_id: id, meta: { also } });
    if (e) return e.message;
  }
  if (!old?.length) return null;
  const { error: e } = await db.from("events").delete().in("id", old.map((r) => r.id));
  return e?.message ?? null;
}

/** From what was ticked: the first one and the others, always in the same order and never twice. */
export function sortTriggers(ticked: unknown[]): { trigger_type: Trigger; also: Trigger[] } | null {
  const [first, ...also] = TRIGGERS.filter((t) => ticked.includes(t));
  return first ? { trigger_type: first, also } : null;
}
