import "server-only";
import { withAccount } from "./account-scope";
import { accountOfInstagram, firstAccountOnly } from "./accounts";
import { db } from "./supabase/admin";
import * as ig from "./instagram";
import { fill } from "./variables";
import { matchStrength } from "./keywords";
import { addTriggers, otherTriggers } from "./triggers";
import { checkFollow, claimAdvance, loadRun, logMessage, profileIsOld, refreshProfile, settings, track, trackOnce, upsertContact, vars, type Loaded, type WithCustom } from "./engine-data";
import { sendFollowGate, sendText } from "./engine-send";
import { extractEmail, matchChoice, MAX_TRIES, saysNo, saysSkip, saysYes } from "./replies";
import { ownerTapped, ownerWrote } from "./engine-continue";
import { executeRun } from "./engine-run";
import { justMoved, messageOf, rewind, saveConsent, takeBackConsent, whenSent } from "./engine-mind";
import { gaveConsent } from "./contacts";
import { afterChoice, buttonAction, choices, mediaIds, nextNumber, nextStep, pathChoices, pathOf, splits, stepsAfter, triggersOf, type Automation, type Contact, type Run } from "./types";

/* The engine: what comes in from Instagram, and which conversation it starts or continues.
   engine-run.ts runs the steps, engine-mind.ts is for who taps an earlier button again, engine-send.ts sends, engine-data.ts reads and writes the database. */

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
    // Instagram says for which of the owner's accounts it is. Everything below only sees that account.
    await withAccount(await accountOfInstagram(entry.id), async () => {
      for (const change of entry.changes || []) {
        if (change.field === "comments" || change.field === "live_comments") await handleComment(change.value);
      }
      for (const ev of entry.messaging || []) await handleMessaging(ev);
    });
  }
}

/**
 * Unique key per webhook event so Meta's retries don't trigger flows twice. A comment on a post that two accounts share comes in once
 * for each of them, with the same number: those are two.
 */
export function dedupeKey(payload: WebhookPayload, account = 1): string | null {
  const key = eventKey(payload);
  return key && account > 1 ? `${key}@${account}` : key;
}

function eventKey(payload: WebhookPayload): string | null {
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
  // This comment may have come in before and been cut off halfway: resumeDueRuns finishes that conversation, don't start a second one.
  const [s, { data: started }, { data: list }] = await Promise.all([
    settings(),
    db().from("runs").select("id").eq("comment_id", commentId).limit(1),
    db().from("automations").select("*").eq("active", true).eq("trigger_type", "comment"),
  ]);
  const own = s?.ig_user_id || (await firstAccountOnly(process.env.IG_USER_ID));
  if (v.from.id === own || (s?.ig_username && v.from.username === s.ig_username)) return; // our own replies

  if (started?.length) return;

  const mediaId = v.media?.original_media_id ?? v.media?.id ?? null; // comments on an ad count for the original post
  await track("comment_received", { media_id: mediaId, meta: { comment_id: commentId } }); // no name or text: nobody needs them, and they would stay after the person is deleted
  if (s?.global_pause) return;

  const candidates = ((list || []) as Automation[])
    .filter((a) => !a.media_id || (!!mediaId && mediaIds(a).includes(mediaId)));
  const automation = mostPrecise(candidates, v.text || "", (a) => !!a.media_id);
  if (!automation) return;

  const contact = await upsertContact(v.from.id, { username: v.from.username });
  // Saved before anything is sent, so it can be picked up again when the app is cut off.
  const run = await startRun(automation, contact.id, { comment_id: commentId, media_id: mediaId });
  if (!run) {
    await track("cooldown_skipped", { automation_id: automation.id, contact_id: contact.id, media_id: mediaId });
    return;
  }
  await track("keyword_matched", { automation_id: automation.id, contact_id: contact.id, media_id: mediaId, meta: { text: v.text?.slice(0, 300) } });
  // At the same time: Instagram takes a few seconds for each, and the DM doesn't have to wait for the public reply.
  await Promise.all([replyInPublic(commentId, automation, contact, mediaId), executeRun(run.id, { run, automation, contact })]);
}

/** The one that answers this text: a chosen post or story goes before "any", then the longest keyword, and "any text" comes last. */
function mostPrecise(list: Automation[], text: string, chosen: (a: Automation) => boolean): Automation | undefined {
  return list.map((a) => ({ a, chosen: Number(chosen(a)), fits: matchStrength(text, a.keywords, a.match_mode) }))
    .filter((x) => x.fits >= 0)
    .sort((x, y) => y.chosen - x.chosen || y.fits - x.fits)[0]?.a;
}

/** Public reply under the comment (random variation, like ManyChat). */
async function replyInPublic(commentId: string, automation: Automation, contact: Contact, mediaId: string | null) {
  if (automation.public_reply_enabled && automation.public_replies?.length) {
    const reply = automation.public_replies[Math.floor(Math.random() * automation.public_replies.length)];
    try {
      await ig.replyToComment(commentId, fill(reply, vars(contact, automation)));
      await track("public_reply_sent", { automation_id: automation.id, contact_id: contact.id, media_id: mediaId });
    } catch (e) {
      await track("error", { automation_id: automation.id, contact_id: contact.id, meta: { where: "public_reply", message: String(e) } });
    }
  }
}

/** Failed conversations don't count: whoever got nothing can comment again right away. */
async function inCooldown(automation: Automation, contactId: string) {
  if (!automation.cooldown_hours) return false;
  const since = new Date(Date.now() - automation.cooldown_hours * 3600_000).toISOString();
  const { count } = await db().from("runs").select("id", { count: "exact", head: true }).eq("automation_id", automation.id).eq("contact_id", contactId).neq("status", "failed").gte("started_at", since);
  return (count || 0) > 0;
}

/**
 * Saves a new conversation and gives it back, or null while the waiting time runs. Two comments at the same moment would both
 * pass that check, so only one at a time may do it: dedupe_key is unique, which makes a row in webhook_events a lock.
 */
async function startRun(automation: Automation, contactId: string, start: { comment_id?: string; media_id?: string | null; step_index?: number; data?: object }): Promise<Run | null> {
  const save = async () => {
    const { data, error } = await db().from("runs").insert({ automation_id: automation.id, contact_id: contactId, status: "active", ...start }).select("*").single();
    if (error || !data) throw new Error(error?.message || "The conversation couldn't be saved."); // the queue tries again
    return data as Run;
  };
  if (!automation.cooldown_hours) return save();

  const lock = `start:${automation.id}:${contactId}`;
  const now = new Date().toISOString();
  const take = () => db().from("webhook_events").insert({ payload: {}, dedupe_key: lock, received_at: now, processed_at: now });
  let { error } = await take();
  if (error?.code === "23505") {
    await db().from("webhook_events").delete().eq("dedupe_key", lock).lt("received_at", new Date(Date.now() - 60_000).toISOString()); // left behind when the app was cut off
    ({ error } = await take());
  }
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
  if (ev.read || ev.reaction || ev.message?.is_deleted) return;
  if (ev.message?.is_echo) { // sent from this account: by the app, or by the owner in Instagram
    if (ev.message.text && ev.recipient?.id && !(await settings())?.global_pause) await ownerWrote(ev.recipient.id, ev.message.text);
    return;
  }
  const igsid = ev.sender?.id;
  // A tap on a button says which conversation it belongs to: read that right away, next to the rest.
  const [, tapped, action] = (ev.postback?.payload || ev.message?.quick_reply?.payload || "").match(/^RUN:([^:]+):([^:]+)/) || [];
  const conversation = tapped ? loadRun(tapped) : null;
  const s = await settings();
  const own = s?.ig_user_id || (await firstAccountOnly(process.env.IG_USER_ID));
  if (!igsid) return;
  if (igsid === own) {
    const theirs = await conversation;
    if (theirs && !s?.global_pause) await ownerTapped(theirs, action, ev.postback?.title ?? null);
    return;
  }

  const contact = await upsertContact(igsid, { last_inbound_at: new Date().toISOString() });
  const text = ev.message?.text?.trim() || ev.postback?.title || null;
  const logged = logMessage(contact.id, "in", text, ev.postback ? { postback: ev.postback } : ev.message?.attachments ? { attachments: ev.message.attachments } : ev.message?.is_unsupported ? { unsupported: true } : undefined, ev.message?.mid || ev.postback?.mid);
  try {
    if (!s?.global_pause) {
      if (conversation) await tappedButton(await conversation, action, contact, text);
      else await answerMessage(ev, contact, text);
    }
  } finally {
    await logged;
    // after the answer, so it never slows a reply down
    if (profileIsOld(contact as Contact & WithCustom)) await refreshProfile(contact);
  }
}

async function answerMessage(ev: MessagingEvent, contact: Contact, text: string | null) {
  // Free text answering a waiting step?
  const { data: waiting } = await db().from("runs").select("*").eq("contact_id", contact.id).eq("status", "waiting").order("updated_at", { ascending: false }).limit(1);
  const run = waiting?.[0] as Run | undefined;
  if (run && text) {
    const fresh = Date.now() - new Date((run as unknown as { updated_at: string }).updated_at).getTime() < 24 * 3600_000;
    if (fresh && (await handleFreeText(run, text, contact))) return;
  }

  // New trigger?
  const ref = ev.referral?.ref || ev.postback?.referral?.ref || ev.message?.referral?.ref;
  const [{ data: list }, others] = await Promise.all([db().from("automations").select("*").eq("active", true), otherTriggers(db())]);
  const autos: Automation[] = addTriggers((list || []) as Automation[], others);
  let match: Automation | undefined;
  const story = ev.message?.reply_to?.story;
  let how: Automation["trigger_type"] = "dm_keyword";
  const find = (by: Automation["trigger_type"], pick: (list: Automation[]) => Automation | undefined) => {
    if (!match && (match = pick(autos.filter((a) => triggersOf(a).includes(by))))) how = by;
  };
  if (ref) find("ref_link", (l) => l.find((a) => a.keywords.some((k) => k.toLowerCase() === ref.toLowerCase())));
  if (story) find("story_reply", (l) => mostPrecise(l.filter((a) => !a.stories?.length || a.stories.includes(story.id)), text || "", (a) => !!a.stories?.length));
  if (text) find("dm_keyword", (l) => mostPrecise(l, text, () => false));

  if (match) {
    // The person already messaged us, so a "tap to continue" opening is not needed: skip it.
    // An opening whose button opens a link is the content itself, so that one is sent.
    const steps = match.steps || [];
    const start = steps[0]?.type === "opening_dm" && buttonAction(steps[0]) === "next" && choices(steps[0]).length === 1 ? 1 : 0;
    // One that also starts with a comment counts who answered: this person did, by writing to us.
    const opened = start === 1 || match.trigger_type === "comment";
    const run = await startRun(match, contact.id, { step_index: start, data: { opened } });
    if (!run) return;
    await track("keyword_matched", { automation_id: match.id, contact_id: contact.id, meta: { text: text?.slice(0, 300), trigger: how, ref } });
    await refreshProfile(contact);
    if (opened) await track("opened", { automation_id: match.id, contact_id: contact.id, run_id: run.id });
    await executeRun(run.id, { run, automation: match, contact });
    return;
  }
}

async function handleFreeText(run: Run, text: string, contact: Contact): Promise<boolean> {
  const loaded = await loadRun(run.id);
  if (!loaded) return false;
  const step = loaded.automation.steps[run.step_index];
  if (!step) return false;

  switch (run.waiting_for) {
    case "open":
    case "next": {
      if (!splits(step)) return handleAction(loaded, run.waiting_for === "open" ? "OPEN" : "NEXT", contact).then(() => true);
      const picked = matchChoice(text, pathChoices(step)); // unclear: no answer, the buttons keep working
      return picked ? handleAction(loaded, `PICK.${pathOf(step, picked.key)}`, contact).then(() => true) : false;
    }
    case "follow":
      // Someone who keeps chatting without following isn't asked again and again; the button keeps working.
      if (run.attempts >= MAX_TRIES && !(await checkFollow(contact))) return false;
      return handleAction(loaded, "FOLLOWED", contact).then(() => true);
    case "email": {
      await answered(run, contact);
      const email = extractEmail(text);
      if (!email) {
        if (step.type === "ask_email" && step.allow_skip && saysSkip(text)) return handleAction(await loadRun(run.id), "SKIP_EMAIL", contact).then(() => true);
        const asked = messageOf(loaded.automation.steps, run.step_index, "NL_NO");
        if (saysNo(text) && gaveConsent(contact.newsletter_status) && asked >= 0 && asked < run.step_index) return tappedButton({ ...loaded, run }, "NL_NO", contact).then(() => true); // "maybe later", written instead of tapped
        if (run.attempts >= MAX_TRIES) {
          await goOnAfter({ ...loaded, run }); // give up asking; continue without email
          return true;
        }
        await db().from("runs").update({ attempts: run.attempts + 1 }).eq("id", run.id);
        if (step.type === "ask_email") await sendText(contact, step.invalid_text);
        return true;
      }
      const { data: updated } = await db().from("contacts").update({ email, email_collected_at: new Date().toISOString(), source_automation_id: loaded.automation.id }).eq("id", contact.id).select("*").single();
      const person = (updated as Contact) || contact;
      await Promise.all([
        track("email_collected", { automation_id: loaded.automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id }),
        step.type === "ask_email" && step.confirm_text ? sendText(person, fill(step.confirm_text, vars(person, loaded.automation))) : null,
      ]);
      await goOnAfter({ run, automation: loaded.automation, contact: person });
      return true;
    }
    case "newsletter":
      if (saysYes(text)) return handleAction(loaded, "NL_YES", contact).then(() => true);
      if (saysNo(text)) return handleAction(loaded, "NL_NO", contact).then(() => true);
      return false;
  }
  return false;
}

/** The first DM after a comment got an answer: from now on normal DMs are allowed. */
async function answered(run: Run, contact: Contact) {
  if (!run.comment_id || run.data?.opened) return;
  run.data = { ...run.data, opened: true };
  await Promise.all([
    db().from("runs").update({ data: run.data }).eq("id", run.id),
    track("opened", { automation_id: run.automation_id, contact_id: contact.id, run_id: run.id, media_id: run.media_id }),
    knowName(contact),
  ]);
}

/** Their name, for {first_name} in the next message. Known already: don't let them wait for it. handleMessaging keeps the profile fresh. */
async function knowName(contact: Contact) {
  if (!contact.name) await refreshProfile(contact);
}

/** On with the next message. False when another message was first. */
async function goOnAfter({ run, automation, contact }: Loaded): Promise<boolean> {
  const moved = await claimAdvance(run, nextStep(automation.steps, run.step_index));
  if (moved) await executeRun(run.id, { run: moved, automation, contact });
  return !!moved;
}

/** A tap on any button in the chat. One of an earlier message: the conversation goes on from there again (engine-mind.ts). */
async function tappedButton(given: Loaded | null, action: string, contact: Contact, title?: string | null): Promise<void> {
  if (!given || given.contact.id !== contact.id) return;
  const mind = action.startsWith("NL_");
  const loaded = mind ? await whenSent(given) : given;
  const { run, automation: { steps } } = loaded;
  const at = messageOf(steps, run.step_index, action, title);
  const open = ["waiting", "expired", "completed"].includes(run.status) || (run.status === "failed" && !!run.data?.opened);
  if (at === run.step_index || at < 0 || !open) return handleAction(loaded, action, contact);
  if (at > run.step_index) return; // the owner moved the messages around
  // The other answer about emails always counts. For the rest, a double tap is one tap.
  if (justMoved(run) && !(mind && gaveConsent(loaded.contact.newsletter_status) !== (action === "NL_YES"))) return;
  const back = await rewind(loaded, at);
  if (back) await handleAction(back, action, contact);
}

async function handleAction(loaded: Loaded | null, action: string, contact: Contact): Promise<void> {
  if (!loaded || loaded.contact.id !== contact.id) return;
  const { run, automation } = loaded;
  const step = automation.steps[run.step_index];
  // A tap on the first message proves it arrived, also when Instagram's answer got lost and we thought it had failed.
  const arrived = run.status === "failed" && ((action === "OPEN" && step?.type === "opening_dm") || (action === "FOLLOWED" && step?.type === "follow_gate" && run.step_index === 0)
    || (!!run.comment_id && !run.data?.opened && ((action.startsWith("NL_") && step?.type === "newsletter_optin") || ((action === "NEXT" || action.startsWith("PICK.")) && step?.type === "message"))));
  // People often answer after a few days. Their tap opens Instagram's 24 hours again, so the conversation goes on where it was.
  const late = run.status === "expired";
  if ((run.status !== "waiting" && !arrived && !late) || !step) return; // stale button: ignore

  const picked = action === "OPEN" || action === "NEXT" || action.startsWith("PICK.") ? pathChoices(step).find((c) => `PICK.${pathOf(step, c.key)}` === action) ?? pathChoices(step)[0] : undefined;
  if (action.startsWith("PICK.")) action = step.type === "opening_dm" ? "OPEN" : "NEXT";
  const to = picked ? afterChoice(automation.steps, run.step_index, picked.key) : nextStep(automation.steps, run.step_index);
  const pick = picked && { pick: pathOf(step, picked.key) };
  const tap = (n: number) => ({ tap: n, ...pick });
  const goOn = (moved: Run) => executeRun(run.id, { run: moved, automation, contact });

  switch (action) {
    case "OPEN": {
      if (step.type !== "opening_dm" && run.waiting_for !== "open") return;
      const [moved] = await Promise.all([claimAdvance(run, to, { data: { ...run.data, opened: true } }), knowName(contact)]);
      if (!moved) return;
      if (!run.data?.opened) await track("opened", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id }); // a tap on a link button counted already
      if (picked || (run.data?.opened && buttonAction(step) === "next")) await trackOnce(run, "next_tapped", tap(0), tap(0)); // after a follow check, which counted as "opened"
      return goOn(moved);
    }
    case "NEXT": {
      if (step.type !== "message") return;
      await answered(run, contact);
      const moved = await claimAdvance(run, to);
      if (!moved) return;
      await Promise.all([trackOnce(run, "next_tapped", tap(nextNumber(automation.steps, run.step_index)), tap(nextNumber(automation.steps, run.step_index))), goOn(moved)]);
      return;
    }
    case "FOLLOWED": {
      if (step.type !== "follow_gate") return;
      // Only a follow that Instagram confirms opens the next step. No answer from Instagram counts as "not yet": they can tap again.
      const follows = await checkFollow(contact);
      const about = { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id };
      if (!run.data?.opened) { // the check was the first message: they answered, so from now on normal DMs are allowed
        run.data = { ...run.data, opened: true };
        await Promise.all([db().from("runs").update({ data: run.data }).eq("id", run.id), track("opened", about)]);
      }
      if (follows) {
        const moved = await claimAdvance(run, afterChoice(automation.steps, run.step_index, "new"));
        if (!moved) return;
        await Promise.all([trackOnce(run, "follow_confirmed", { after_gate: true }), goOn(moved)]);
        return;
      }
      await db().from("runs").update({ status: "waiting", attempts: run.attempts + 1, updated_at: new Date().toISOString() }).eq("id", run.id);
      await track(follows === null ? "follow_unknown" : "follow_not_confirmed", about);
      await sendFollowGate(loaded, step.still_not_following_text);
      return;
    }
    case "SKIP_EMAIL": {
      if (step.type !== "ask_email") return;
      await answered(run, contact);
      if (await goOnAfter({ run, automation, contact })) await trackOnce(run, "email_skipped");
      return;
    }
    case "NL_YES":
    case "NL_NO": {
      if (step.type !== "newsletter_optin") return;
      await answered(run, contact);
      const yes = action === "NL_YES";
      if (run.data?.again) await db().from("events").delete().eq("run_id", run.id).in("type", ["newsletter_optin", "newsletter_declined"]); // one answer per person in the results: the last
      // Yes without their address: it is asked next, so the thank-you can wait.
      const asksEmail = stepsAfter(automation.steps, run.step_index, splits(step) && yes ? "yes" : undefined).some((s) => s.type === "ask_email");
      // "Maybe later" before the email question: don't ask for the address either, just send what they came for.
      const moved = await claimAdvance(run, afterChoice(automation.steps, run.step_index, yes ? "yes" : "no"), !yes && asksEmail ? { data: { ...run.data, no_email: true } } : {});
      if (!moved) return;
      if (yes) {
        await saveConsent(contact, step.text);
        await track("newsletter_optin", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id });
        if (step.yes_reply && (contact.email || !asksEmail)) await sendText(contact, fill(step.yes_reply, vars(contact, automation)));
      } else {
        if (gaveConsent(contact.newsletter_status)) await takeBackConsent(contact);
        await track("newsletter_declined", { automation_id: automation.id, contact_id: contact.id, run_id: run.id });
        if (step.no_reply) await sendText(contact, fill(step.no_reply, vars(contact, automation)));
      }
      return goOn(moved);
    }
  }
}
