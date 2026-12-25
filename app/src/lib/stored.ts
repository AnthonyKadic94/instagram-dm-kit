import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Settings that were added later are kept as rows in `events`, so existing databases need no change. The newest row counts.
 * db is passed in, because the Claude tools (mcp/server.mts) use this too.
 */
export async function newestRow<T>(db: SupabaseClient, type: string): Promise<{ meta: T; at: number } | null> {
  const { data, error } = await db.from("events").select("meta, created_at").eq("type", type).order("id", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return data?.[0] ? { meta: data[0].meta as T, at: Date.parse(data[0].created_at) } : null;
}

/** Saves a new version and removes the older ones. Returns an error text, or null when it worked. */
export async function storeRow(db: SupabaseClient, type: string, meta: object): Promise<string | null> {
  const { data, error } = await db.from("events").insert({ type, meta }).select("id").single();
  if (error) return error.message;
  await db.from("events").delete().eq("type", type).lt("id", data.id);
  return null;
}
