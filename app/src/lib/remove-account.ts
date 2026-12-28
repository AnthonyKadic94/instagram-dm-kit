import "server-only";
import { withAccount } from "./account-scope";
import { accounts, forgetAccounts, removedAccounts } from "./accounts";
import { clearCredsCache, unsubscribeApp } from "./instagram";
import { emptyLibrary } from "./library";
import { db } from "./supabase/admin";
import { SINCE, TYPE as TWO_STEP } from "./two-step";
import { SETTINGS as UPDATE } from "./update";

/** Kept with the first account, but they belong to the whole app: they stay when that account goes. */
const OF_THE_APP = [TWO_STEP, SINCE, UPDATE];
// Events and messages first: deleting a person then has little left to take along.
const TABLES = ["events", "messages", "email_log", "runs", "contacts", "automations", "newsletters"];
const PART = 5000; // rows per request, so a big table doesn't take too long for the database
const KEEP_LOOKING = 7 * 86400_000;

/** Everything of the account of withAccount(), also what somebody's comment added while it was being removed. */
async function deleteEverything() {
  for (const table of TABLES) {
    for (;;) {
      let rows = db().from(table).select("id"), gone = db().from(table).delete();
      if (table === "events") for (const type of OF_THE_APP) { rows = rows.neq("type", type); gone = gone.neq("type", type); }
      const { data, error } = await rows.order("id").range(PART - 1, PART - 1).maybeSingle();
      if (error) throw new Error(error.message);
      const { error: failed } = await (data ? gone.lte("id", data.id) : gone.not("id", "is", null));
      if (failed) throw new Error(failed.message);
      if (!data) break;
    }
  }
  await emptyLibrary();
}

/** How much would be deleted, for the question in Settings. */
export const accountSize = (id: number) => withAccount(id, async () => {
  const count = async (table: string) => {
    const { count: n, error } = await db().from(table).select("id", { count: "exact", head: true });
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  const [automations, contacts] = await Promise.all([count("automations"), count("contacts")]);
  return { automations, contacts };
});

/**
 * Takes an Instagram account out of the app and deletes everything of it. The others aren't touched. The last one can't be removed.
 * It is out of the app first, so nothing is sent any more, and then its data goes. When that is cut off, /api/cron finishes it.
 * Returns true when everything is gone already.
 */
export async function removeAccount(id: number): Promise<boolean> {
  const list = await accounts(true);
  const account = list.find((a) => a.id === id);
  if (!account) throw new Error("This account is not in the app any more.");
  if (list.length < 2) throw new Error("This is the only account in the app. Add the other one first.");
  return withAccount(id, async () => {
    await unsubscribeApp().catch(() => {}); // no access any more: then Instagram has stopped already, or it is ignored when it comes in
    const now = new Date().toISOString();
    const empty = { access_token: null, ig_user_id: null, ig_username: null, token_expires_at: null, email_from: null, email_reply_to: null, brand_name: null, default_reply: null, global_pause: true };
    const { error } = await db().from("settings").update({ ...empty, removed_at: now, updated_at: now }).eq("id", 1);
    if (error) throw new Error(error.message);
    forgetAccounts();
    clearCredsCache();
    try {
      // What Instagram sent us, exactly as it came in.
      if (account.igUserId) {
        const { error: kept } = await db().from("webhook_events").delete().contains("payload", { entry: [{ id: account.igUserId }] });
        if (kept) throw new Error(kept.message);
      }
      await deleteEverything();
      return true;
    } catch (e) {
      console.error("removing an account isn't finished", e);
      return false;
    }
  });
}

/** For /api/cron: finishes what was cut off, and deletes what still came in during the last moment. */
export async function finishRemovals() {
  for (const { id, at } of await removedAccounts()) if (Date.now() - at < KEEP_LOOKING) await withAccount(id, deleteEverything);
}
