import "server-only";
import { db } from "./supabase/admin";

/** Deletes everything stored about one person. Returns an error text, or null when it worked. */
export async function forgetPerson(igsid: string): Promise<string | null> {
  const { data: contact } = await db().from("contacts").select("username").eq("igsid", igsid).maybeSingle();
  const names = new Set<string>(contact?.username ? [contact.username] : []);

  // What Instagram sent us, exactly as it came in (kept for up to 30 days).
  const from = { entry: [{ changes: [{ value: { from: { id: igsid } } }] }] };
  const { data: comments, error: readError } = await db().from("webhook_events").select("payload").contains("payload", from).limit(1000);
  if (readError) return readError.message;
  for (const c of comments || []) {
    const name = c.payload?.entry?.[0]?.changes?.[0]?.value?.from?.username;
    if (name) names.add(name);
  }
  for (const part of [from, { entry: [{ messaging: [{ sender: { id: igsid } }] }] }, { entry: [{ messaging: [{ recipient: { id: igsid } }] }] }]) {
    const { error } = await db().from("webhook_events").delete().contains("payload", part);
    if (error) return error.message;
  }

  // Older versions kept the name and text with each counted comment. The comment stays counted, without them.
  for (const username of names) {
    const { data: counted, error } = await db().from("events").select("id, meta").eq("type", "comment_received").contains("meta", { username }).limit(1000);
    if (error) return error.message;
    for (const e of counted || []) {
      const { error: notCleaned } = await db().from("events").update({ meta: { comment_id: e.meta.comment_id } }).eq("id", e.id);
      if (notCleaned) return notCleaned.message;
    }
  }

  // Last, so that after an error it can simply be tried again. Takes conversations, messages, events and the email log along.
  const { error } = await db().from("contacts").delete().eq("igsid", igsid);
  return error?.message ?? null;
}
