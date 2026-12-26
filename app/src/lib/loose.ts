import "server-only";
import { db } from "./supabase/admin";
import type { Step } from "./types";

/**
 * Messages in the drawing of an automation that aren't connected yet. Kept apart from the automation itself, as one row in `events`
 * (so existing databases need no change): what sends the messages never sees them.
 */
const TYPE = "loose_messages";

export async function looseOf(id: string): Promise<Step[]> {
  const { data, error } = await db().from("events").select("meta").eq("type", TYPE).eq("automation_id", id).order("id", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return ((data?.[0]?.meta as { steps?: Step[] } | undefined)?.steps ?? []);
}

/** Returns an error text, or null when it worked. */
export async function saveLoose(id: string, steps: Step[]): Promise<string | null> {
  const { data: old, error } = await db().from("events").select("id").eq("type", TYPE).eq("automation_id", id);
  if (error) return error.message;
  if (steps.length) {
    const { error: e } = await db().from("events").insert({ type: TYPE, automation_id: id, meta: { steps } });
    if (e) return e.message;
  }
  if (!old?.length) return null;
  const { error: e } = await db().from("events").delete().in("id", old.map((r) => r.id));
  return e?.message ?? null;
}
