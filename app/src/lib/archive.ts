import "server-only";
import { db } from "./supabase/admin";

const TYPE = "automation_archived";

/**
 * Archived automations are marked by one row in `events` (no extra column, so existing databases need no change).
 * An archived automation is always off; turning it on takes it out of the archive.
 */
export async function archivedIds(): Promise<Set<string>> {
  const { data, error } = await db().from("events").select("automation_id").eq("type", TYPE);
  if (error) throw new Error(error.message);
  return new Set((data || []).map((r) => r.automation_id as string | null).filter((id): id is string => !!id));
}

/** Returns an error text, or null when it worked. */
export async function archive(id: string): Promise<string | null> {
  // Off first: if the second step fails, it is at least no longer replying.
  const { error } = await db().from("automations").update({ active: false, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return error.message;
  if ((await archivedIds()).has(id)) return null;
  const { error: e } = await db().from("events").insert({ type: TYPE, automation_id: id, meta: {} });
  return e?.message ?? null;
}

export async function unarchive(id: string): Promise<string | null> {
  const { error } = await db().from("events").delete().eq("type", TYPE).eq("automation_id", id);
  return error?.message ?? null;
}
