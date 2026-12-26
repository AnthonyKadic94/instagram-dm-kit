import "server-only";
import { db } from "./supabase/admin";
import * as ig from "./instagram";
import { fill } from "./variables";
import { matchesKeyword } from "./keywords";
import { checkFollow, claimAdvance, loadRun, logMessage, profileIsOld, refreshProfile, settings, track, upsertContact, vars, type WithCustom } from "./engine-data";
import { sendFollowGate, sendText } from "./engine-send";
import { executeRun } from "./engine-run";
import { buttonAction, mediaIds, nextNumber, type Automation, type Contact, type Run } from "./types";

/* The engine: what comes in from Instagram, and which conversation it starts or continues.
   engine-run.ts runs the steps, engine-send.ts sends, engine-data.ts reads and writes the database. */

// =====================================================================
// Entry point: one webhook payload from Meta
// =====================================================================

type CommentValue = {
  id?: string;
  comment_id?: string; // Unified Login sends this instead of `id`
  text?: string;
  from?: { id: string; username?: string };
  media?: { id: string; original_media_id?: string; media_product_type?: string };
  parent_id?: string;
};

type MessagingEvent = {
  sender: { id: string };
  recipient: { id: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    /** Instagram got a message it does not pass on to apps (for example a forwarded profile): no text, no link. */
    is_unsupported?: boolean;
    quick_reply?: { payload: string };
    reply_to?: { story?: { id: string; url?: string }; mid?: string };
    attachments?: { type: string; payload?: { url?: string; title?: string } }[];
    referral?: { ref?: string };
  };
  postback?: { mid?: string; title?: string; payload?: string; referral?: { ref?: string } };
  referral?: { ref?: string; source?: string; type?: string };
  read?: unknown;
  reaction?: unknown;
};

export type WebhookPayload = {
  object?: string;
  entry?: { id: string; time?: number; changes?: { field: string; value: CommentValue }[]; messaging?: MessagingEvent[] }[];
};

export async function processPayload(payload: WebhookPayload) {
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field === "comments" || change.field === "live_comments") await handleComment(change.value);
    }
    for (const ev of entry.messaging || []) await handleMessaging(ev);
  }
}

/** Unique key per webhook event so Meta's retries don't trigger flows twice. */
export function dedupeKey(payload: WebhookPayload): string | null {
  const e = payload.entry?.[0];
  const c = e?.changes?.[0];
  const commentId = c?.value?.id || c?.value?.comment_id;
  if (commentId) return `c:${commentId}`;
  const m = e?.messaging?.[0];
  if (!m) return null;
  const mid = m.message?.mid || m.postback?.mid;
  if (mid) return `m:${mid}:${m.postback ? "pb" : "msg"}`;
  if (m.referral) return `r:${m.sender.id}:${m.timestamp}`;
  return null;
}

// =====================================================================
// Comments
// =====================================================================

async function handleComment(v: CommentValue) {
  const commentId = v?.id || v?.comment_id;
  if (!commentId || !v.from?.id) return;
  const s = await settings();
  const own = s?.ig_user_id || process.env.IG_USER_ID;
  if (v.from.id === own || (s?.ig_username && v.from.username === s.ig_username)) return; // our own replies

  // This comment came in before and was cut off halfway: resumeDueRuns finishes that conversation, don't start a second one.
  const { data: started } = await db().from("runs").select("id").eq("comment_id", commentId).limit(1);
  if (started?.length) return;

  const mediaId = v.media?.original_media_id ?? v.media?.id ?? null; // comments on an ad count for the original post
  await track("comment_received", { media_id: mediaId, meta: { comment_id: commentId } }); // no name or text: nobody needs them, and they would stay after the person is deleted
  if (s?.global_pause) return;

  const { data: list } = await db().from("automations").select("*").eq("active", true).eq("trigger_type", "comment");
  const candidates = ((list || []) as Automation[])
    .filter((a) => !a.media_id || (!!mediaId && mediaIds(a).includes(mediaId)))
    .filter((a) => matchesKeyword(v.text || "", a.keywords, a.match_mode))
    .sort((a, b) => Number(!!b.media_id) - Number(!!a.media_id)); // post-specific beats "any post"
  const automation = candidates[0];
  if (!automation) return;

  const contact = await upsertContact(v.from.id, { username: v.from.username });
  // Saved before anything is sent, so it can be picked up again when the app is cut off.
  const runId = await startRun(automation, contact.id, { comment_id: commentId, media_id: mediaId });
  if (!runId) {
    await track("cooldown_skipped", { automation_id: automation.id, contact_id: contact.id, media_id: mediaId });
    return;
  }
  await track("keyword_matched", { automation_id: automation.id, contact_id: contact.id, media_id: mediaId, meta: { text: v.text?.slice(0, 300) } });

  // public reply under the comment (random variation, like ManyChat)
  if (automation.public_reply_enabled && automation.public_replies?.length) {
    const reply = automation.public_replies[Math.floor(Math.random() * automation.public_replies.length)];
    try {
      await ig.replyToComment(commentId, fill(reply, vars(contact, automation)));
      await track("public_reply_sent", { automation_id: automation.id, contact_id: contact.id, media_id: mediaId });
    } catch (e) {
      await track("error", { automation_id: automation.id, contact_id: contact.id, meta: { where: "public_reply", message: String(e) } });
    }
  }

  await executeRun(runId);
}

/** Failed conversations don't count: whoever got nothing can comment again right away. */
async function inCooldown(automation: Automation, contactId: string) {
  if (!automation.cooldown_hours) return false;
  const since = new Date(Date.now() - automation.cooldown_hours * 3600_000).toISOString();
  const { count } = await db().from("runs").select("id", { count: "exact", head: true }).eq("automation_id", automation.id).eq("contact_id", contactId).neq("status", "failed").gte("started_at", since);
  return (count || 0) > 0;
}

/**
 * Saves a new conversation and gives its id, or null while the waiting time runs. Two comments at the same moment would both
 * pass that check, so only one at a time may do it: dedupe_key is unique, which makes a row in webhook_events a lock.
 */
async function startRun(automation: Automation, contactId: string, start: { comment_id?: string; media_id?: string | null; step_index?: number; data?: object }): Promise<string | null> {
  const save = async () => {
    const { data, error } = await db().from("runs").insert({ automation_id: automation.id, contact_id: contactId, status: "active", ...start }).select("id").single();
    if (error || !data) throw new Error(error?.message || "The conversation couldn't be saved."); // the queue tries again
    return data.id as string;
  };
  if (!automation.cooldown_hours) return save();

  const lock = `start:${automation.id}:${contactId}`;
  const now = new Date().toISOString();
  await db().from("webhook_events").delete().eq("dedupe_key", lock).lt("received_at", new Date(Date.now() - 60_000).toISOString()); // left behind when the app was cut off
  const { error } = await db().from("webhook_events").insert({ payload: {}, dedupe_key: lock, received_at: now, processed_at: now });
  if (error?.code === "23505") return null; // the other comment is starting it right now
  if (error) throw new Error(error.message);
  try {
    return (await inCooldown(automation, contactId)) ? null : await save();
  } finally {
    await db().from("webhook_events").delete().eq("dedupe_key", lock);
  }
}

// =====================================================================
// DMs, button taps, story replies, ref links
// =====================================================================

async function handleMessaging(ev: MessagingEvent) {
  if (ev.message?.is_echo || ev.read || ev.reaction || ev.message?.is_deleted) return;
  const s = await settings();
  const own = s?.ig_user_id || process.env.IG_USER_ID;
  const igsid = ev.sender?.id;
  if (!igsid || igsid === own) return;

  const contact = await upsertContact(igsid, { last_inbound_at: new Date().toISOString() });
  const text = ev.message?.text?.trim() || ev.postback?.title || null;
  await logMessage(contact.id, "in", text, ev.postback ? { postback: ev.postback } : ev.message?.attachments ? { attachments: ev.message.attachments } : ev.message?.is_unsupported ? { unsupported: true } : undefined, ev.message?.mid || ev.postback?.mid);
  try {
    if (!s?.global_pause) await answerMessage(ev, contact, text, s);
  } finally {
    // after the answer, so it never slows a reply down
    if (profileIsOld(contact as Contact & WithCustom)) await refreshProfile(contact);
  }
}

async function answerMessage(ev: MessagingEvent, contact: Contact, text: string | null, s: Awaited<ReturnType<typeof settings>>) {
  const payload = ev.postback?.payload || ev.message?.quick_reply?.payload;
  if (payload?.startsWith("RUN:")) {
    const [, runId, action] = payload.split(":");
    await handleAction(runId, action, contact);
    return;
  }

  // Free text answering a waiting step?
  const { data: waiting } = await db().from("runs").select("*").eq("contact_id", contact.id).eq("status", "waiting").order("updated_at", { ascending: false }).limit(1);
  const run = waiting?.[0] as Run | undefined;
  if (run && text) {
    const fresh = Date.now() - new Date((run as unknown as { updated_at: string }).updated_at).getTime() < 24 * 3600_000;
    if (fresh && (await handleFreeText(run, text, contact))) return;
  }

  // New trigger?
  const ref = ev.referral?.ref || ev.postback?.referral?.ref || ev.message?.referral?.ref;
  const { data: list } = await db().from("automations").select("*").eq("active", true).neq("trigger_type", "comment");
  const autos = (list || []) as Automation[];
  let match: Automation | undefined;
  if (ref) match = autos.find((a) => a.trigger_type === "ref_link" && a.keywords.map((k) => k.toLowerCase()).includes(ref.toLowerCase()));
  if (!match && ev.message?.reply_to?.story) match = autos.find((a) => a.trigger_type === "story_reply" && matchesKeyword(text || "", a.keywords, a.match_mode));
  if (!match && text) match = autos.find((a) => a.trigger_type === "dm_keyword" && matchesKeyword(text, a.keywords, a.match_mode));

  if (match) {
    // The person already messaged us, so a "tap to continue" opening is not needed: skip it.
    // An opening whose button opens a link is the content itself, so that one is sent.
    const steps = match.steps || [];
    const start = steps[0]?.type === "opening_dm" && buttonAction(steps[0]) === "next" ? 1 : 0;
    const runId = await startRun(match, contact.id, { step_index: start, data: { opened: start === 1 } });
    if (!runId) return;
    await track("keyword_matched", { automation_id: match.id, contact_id: contact.id, meta: { text: text?.slice(0, 300), trigger: match.trigger_type, ref } });
    await refreshProfile(contact);
    if (start === 1) await track("opened", { automation_id: match.id, contact_id: contact.id, run_id: runId });
    await executeRun(runId);
    return;
  }

  // Default reply (max once per 24h per person)
  if (s?.default_reply && text) {
    const last = (contact as unknown as { custom: Record<string, string> }).custom?.last_default_reply;
    if (!last || Date.now() - new Date(last).getTime() > 24 * 3600_000) {
      await sendText(contact, s.default_reply);
      await db().from("contacts").update({ custom: { ...((contact as unknown as { custom: object }).custom || {}), last_default_reply: new Date().toISOString() } }).eq("id", contact.id);
    }
  }
}

async function handleFreeText(run: Run, text: string, contact: Contact): Promise<boolean> {
  const loaded = await loadRun(run.id);
  if (!loaded) return false;
  const step = loaded.automation.steps[run.step_index];
  if (!step) return false;
  const lower = text.toLowerCase();

  switch (run.waiting_for) {
    case "open":
      return handleAction(run.id, "OPEN", contact).then(() => true);
    case "next":
      return handleAction(run.id, "NEXT", contact).then(() => true);
    case "follow":
      // Someone who keeps chatting without following isn't asked again and again; the button keeps working.
      if (run.attempts >= 3 && !(await checkFollow(contact))) return false;
      return handleAction(run.id, "FOLLOWED", contact).then(() => true);
    case "email": {
      const email = extractEmail(text);
      if (!email) {
        if (step.type === "ask_email" && step.allow_skip && /^(skip|no|nope|nein)\b/i.test(lower)) return handleAction(run.id, "SKIP_EMAIL", contact).then(() => true);
        if (run.attempts >= 3) {
          // give up asking; continue without email
          await claimAdvance(run);
          await executeRun(run.id);
          return true;
        }
        await db().from("runs").update({ attempts: run.attempts + 1 }).eq("id", run.id);
        if (step.type === "ask_email") await sendText(contact, step.invalid_text);
        return true;
      }
      const { data: updated } = await db().from("contacts").update({ email, email_collected_at: new Date().toISOString(), source_automation_id: loaded.automation.id }).eq("id", contact.id).select("*").single();
      await track("email_collected", { automation_id: loaded.automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id });
      if (step.type === "ask_email" && step.confirm_text) await sendText((updated as Contact) || contact, fill(step.confirm_text, vars((updated as Contact) || contact, loaded.automation)));
      if (await claimAdvance(run)) await executeRun(run.id);
      return true;
    }
    case "newsletter":
      if (/^(y|yes|ja|yep|yeah|sure|ok|okay|please|si|oui)\b/i.test(lower)) return handleAction(run.id, "NL_YES", contact).then(() => true);
      if (/^(n|no|nope|nein|nah|non|later|maybe later|not now)\b/i.test(lower)) return handleAction(run.id, "NL_NO", contact).then(() => true);
      return false;
  }
  return false;
}

export function extractEmail(text: string) {
  const m = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return m ? m[0].toLowerCase() : null;
}

async function handleAction(runId: string, action: string, contact: Contact) {
  const loaded = await loadRun(runId);
  if (!loaded || loaded.contact.id !== contact.id) return;
  const { run, automation } = loaded;
  const step = automation.steps[run.step_index];
  // A tap on the first message proves it arrived, also when Instagram's answer got lost and we thought it had failed.
  const arrived = run.status === "failed" && ((action === "OPEN" && step?.type === "opening_dm") || (action === "FOLLOWED" && step?.type === "follow_gate" && run.step_index === 0));
  // Following can take someone a few days. Their tap opens Instagram's 24 hours again, so the conversation can go on.
  const late = run.status === "expired" && action === "FOLLOWED" && step?.type === "follow_gate";
  if ((run.status !== "waiting" && !arrived && !late) || !step) return; // stale button: ignore

  switch (action) {
    case "OPEN": {
      if (step.type !== "opening_dm") return;
      if (!(await claimAdvance(run, { data: { ...run.data, opened: true } }))) return;
      if (!run.data?.opened) await track("opened", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id }); // a tap on a link button counted already
      else if (buttonAction(step) === "next") await track("next_tapped", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id, meta: { tap: 0 } }); // after a follow check, which counted as "opened"
      await refreshProfile(contact);
      return executeRun(run.id);
    }
    case "NEXT": {
      if (step.type !== "message") return;
      if (!(await claimAdvance(run))) return;
      await track("next_tapped", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id, meta: { tap: nextNumber(automation.steps, run.step_index) } });
      return executeRun(run.id);
    }
    case "FOLLOWED": {
      if (step.type !== "follow_gate") return;
      // Only a follow that Instagram confirms opens the next step. No answer from Instagram counts as "not yet": they can tap again.
      const follows = await checkFollow(contact);
      const about = { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id };
      if (!run.data?.opened) { // the check was the first message: they answered, so from now on normal DMs are allowed
        run.data = { ...run.data, opened: true };
        await db().from("runs").update({ data: run.data }).eq("id", run.id);
        await track("opened", about);
      }
      if (follows) {
        if (!(await claimAdvance(run))) return;
        await track("follow_confirmed", { ...about, meta: { after_gate: true } });
        return executeRun(run.id);
      }
      await db().from("runs").update({ status: "waiting", attempts: run.attempts + 1, updated_at: new Date().toISOString() }).eq("id", run.id);
      await track(follows === null ? "follow_unknown" : "follow_not_confirmed", about);
      await sendFollowGate(loaded, step.still_not_following_text);
      return;
    }
    case "SKIP_EMAIL": {
      if (step.type !== "ask_email") return;
      if (await claimAdvance(run)) {
        await track("email_skipped", { automation_id: automation.id, contact_id: contact.id, run_id: run.id });
        return executeRun(run.id);
      }
      return;
    }
    case "NL_YES":
    case "NL_NO": {
      if (step.type !== "newsletter_optin") return;
      const asksEmail = automation.steps.slice(run.step_index + 1).some((s) => s.type === "ask_email");
      // "Maybe later" before the email question: don't ask for the address either, just send what they came for.
      if (!(await claimAdvance(run, action === "NL_NO" && asksEmail ? { data: { ...run.data, no_email: true } } : {}))) return;
      if (action === "NL_YES") {
        await db()
          .from("contacts")
          .update({ newsletter_status: "subscribed", newsletter_consent_at: new Date().toISOString(), newsletter_consent_text: step.text })
          .eq("id", contact.id);
        await track("newsletter_optin", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id });
        if (step.yes_reply && (contact.email || !asksEmail)) await sendText(contact, fill(step.yes_reply, vars(contact, automation)));
      } else {
        await track("newsletter_declined", { automation_id: automation.id, contact_id: contact.id, run_id: run.id });
        if (step.no_reply) await sendText(contact, fill(step.no_reply, vars(contact, automation)));
      }
      return executeRun(run.id);
    }
  }
}
