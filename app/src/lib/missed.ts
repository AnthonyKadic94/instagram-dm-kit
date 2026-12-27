import "server-only";
import { currentAccount } from "./accounts";
import { db } from "./supabase/admin";
import * as ig from "./instagram";
import { dedupeKey } from "./engine";
import { processStoredEvent } from "./queue";
import { mediaIds, type Automation } from "./types";

/* Instagram tells us about every comment by itself, but now and then it skips one. This looks for those, once a minute (/api/cron). */

const REELS = 10; // per time, so Instagram's limits stay far away; with more reels they take turns
const NEWEST = 5; // for an automation on every post: only the newest ones
const COMMENTS = 20; // per time
const JUST_NOW = 30_000; // Instagram may still be on its way with these
const TOO_OLD = 24 * 3600_000; // nobody wants a DM days later

/** Handles comments that never came in, as if they just did. Gives how many there were. */
export async function catchMissedComments(now = Date.now()): Promise<number> {
  const { data } = await db().from("automations").select("*").eq("active", true).eq("trigger_type", "comment");
  // From when a comment counts, per reel: never from before the automation went live or was last changed.
  const since = new Map<string, number>();
  const count = (id: string, a: Automation) => {
    const from = Math.max(now - TOO_OLD, Date.parse((a as Automation & { updated_at?: string }).updated_at ?? "") || now);
    since.set(id, Math.min(from, since.get(id) ?? Infinity));
  };
  const autos = (data || []) as Automation[];
  for (const a of autos) for (const id of mediaIds(a)) count(id, a);
  const everyPost = autos.filter((a) => !a.media_id);
  if (everyPost.length) for (const id of await ig.newestPosts(NEWEST).catch(() => [])) for (const a of everyPost) count(id, a);

  const reels = [...since.keys()];
  const turn = reels.length > REELS ? (Math.floor(now / 60_000) * REELS) % reels.length : 0;
  const lists = await Promise.all([...reels.slice(turn), ...reels.slice(0, turn)].slice(0, REELS).map(async (mediaId) => {
    const comments = await ig.newestComments(mediaId).catch(() => []); // a deleted reel doesn't stop the others
    return comments.flatMap((c) => {
      const at = Date.parse(c.timestamp);
      return c.from?.id && at >= since.get(mediaId)! && at <= now - JUST_NOW ? [{ ...c, mediaId, at }] : [];
    });
  }));
  const recent = lists.flat().sort((a, b) => a.at - b.at);
  if (!recent.length) return 0;

  const account = await currentAccount();
  const { igUserId } = await ig.getCreds();
  const payloadOf = (c: (typeof recent)[number]) => ({ object: "instagram", entry: [{ id: igUserId, changes: [{ field: "comments", value: { id: c.id, text: c.text, from: c.from, media: { id: c.mediaId } } }] }] });
  const keyOf = (c: (typeof recent)[number]) => dedupeKey(payloadOf(c), account)!;
  const { data: known, error } = await db().from("webhook_events").select("dedupe_key").in("dedupe_key", recent.map(keyOf));
  if (error) throw new Error(error.message); // without this list everybody would seem to be missed
  const came = new Set((known || []).map((k) => k.dedupe_key));

  const ids: number[] = [];
  for (const c of recent.filter((c) => !came.has(keyOf(c))).slice(0, COMMENTS)) {
    // Someone whose data was deleted: their comment did come in, it was only wiped here.
    const { data: counted, error: unsure } = await db().from("events").select("id").eq("type", "comment_received").contains("meta", { comment_id: c.id }).limit(1);
    if (unsure || counted?.length) continue;
    // dedupe_key is unique: if Instagram's own message comes in at this moment, only one of the two is saved.
    const { data: saved } = await db().from("webhook_events").insert({ payload: payloadOf(c), dedupe_key: keyOf(c), attempts: 0 }).select("id").single();
    if (saved) ids.push(saved.id);
  }
  await Promise.all(ids.map((id) => processStoredEvent(id)));
  return ids.length;
}
