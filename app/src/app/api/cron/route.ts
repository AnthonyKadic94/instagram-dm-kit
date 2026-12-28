import { withAccount } from "@/lib/account-scope";
import { accounts, firstAccountOnly } from "@/lib/accounts";
import { finishRemovals } from "@/lib/remove-account";
import { db } from "@/lib/supabase/admin";
import { forgetPerson } from "@/lib/forget";
import { resumeDueRuns } from "@/lib/engine-run";
import { catchMissedComments } from "@/lib/missed";
import { processStoredEvent } from "@/lib/queue";
import { writeViewsDown } from "@/lib/view-nights";
import { getMeFresh as getMe } from "@/lib/instagram";
import { sameSecret } from "@/lib/same-secret";

export const maxDuration = 60;

/**
 * Housekeeping. Vercel Cron calls it daily (vercel.json); for delays and fast
 * retries, also call it every minute from Supabase pg_cron (see supabase/cron.sql).
 */
export async function GET(req: Request) {
  if (!sameSecret(req.headers.get("authorization")?.replace(/^Bearer /, ""), process.env.CRON_SECRET)) return new Response("Unauthorized", { status: 401 });

  const out: Record<string, unknown> = {};

  // 1. retry webhook events that failed or were cut off
  const twoMinAgo = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data: stuck } = await db().from("webhook_events").select("id").is("processed_at", null).lt("received_at", twoMinAgo).lt("attempts", 5).order("id").limit(30);
  for (const r of stuck || []) await processStoredEvent(r.id);
  out.retried = stuck?.length || 0;

  // raw webhook payloads (GDPR: not longer than needed)
  await db().from("webhook_events").delete().lt("received_at", new Date(Date.now() - 30 * 86400_000).toISOString());

  await finishRemovals().catch((e) => { out.removing = `failed: ${String(e)}`; });

  // At the same time, and a problem with one Instagram account doesn't stop the others.
  const list = await accounts();
  const each = await Promise.all(list.map((a) => withAccount(a.id, housekeeping).catch((e) => ({ failed: String(e) }))));
  if (list.length === 1) return Response.json({ ...out, ...each[0] });
  return Response.json({ ...out, accounts: Object.fromEntries(list.map((a, i) => [a.id, each[i]])) });
}

/** For one Instagram account (withAccount). */
async function housekeeping() {
  const out: Record<string, unknown> = {};

  // 2. resume delayed steps, expire stale ones
  out.resumed = await resumeDueRuns();

  // comments Instagram didn't tell us about
  out.missed = await catchMissedComments().catch((e) => `failed: ${String(e)}`);

  // 3. check the Instagram connection (the token doesn't expire, but can be revoked)
  const { data: s } = await db().from("settings").select("*").eq("id", 1).single();
  if (s?.access_token || (await firstAccountOnly(process.env.IG_ACCESS_TOKEN))) {
    try {
      await getMe();
      out.token = "ok";
    } catch (e) {
      out.token = `failed: ${String(e)}`;
    }
  }

  // 4. write down the views of today, for the views per day in the results
  out.views = await writeViewsDown().catch((e) => `failed: ${String(e)}`);

  // 5. GDPR storage limitation: delete inactive contacts after retention period
  const days = s?.retention_days || 730;
  const cutoff = new Date(Date.now() - days * 86400_000).toISOString();
  const { data: old } = await db().from("contacts").select("igsid").lt("last_interaction_at", cutoff).or("newsletter_status.neq.subscribed,email.is.null").limit(50);
  for (const c of old || []) await forgetPerson(c.igsid);
  out.purged_contacts = old?.length || 0;
  return out;
}
