import "server-only";
import { db } from "./supabase/admin";
import { processPayload, type WebhookPayload } from "./engine";

/** Process one stored webhook event; marks it processed or records the error for a retry by cron. */
export async function processStoredEvent(id: number) {
  const { data: row } = await db().from("webhook_events").select("*").eq("id", id).single();
  if (!row || row.processed_at) return;
  // claim it so cron and the live request don't both run it
  const { data: claimed } = await db()
    .from("webhook_events")
    .update({ attempts: row.attempts + 1 })
    .eq("id", id)
    .eq("attempts", row.attempts)
    .is("processed_at", null)
    .select("id");
  if (claimed?.length) await handleClaimed(id, row.payload as WebhookPayload);
}

/** The work itself. Only for who claimed the event: the webhook does that while saving it (attempts: 1), which saves two trips to the database. */
export async function handleClaimed(id: number, payload: WebhookPayload) {
  try {
    await processPayload(payload);
    await db().from("webhook_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", id);
  } catch (e) {
    await db().from("webhook_events").update({ error: e instanceof Error ? e.message : String(e) }).eq("id", id);
  }
}
