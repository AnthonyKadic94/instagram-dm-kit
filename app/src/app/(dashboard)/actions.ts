"use server";

import { MAY_EMAIL } from "@/lib/contacts";
import { cleanWait, savedWait, saveWait, waitHours } from "@/lib/wait";
import type { Measure } from "@/lib/activity-shape";
import { saveMeasures } from "@/lib/overview-choice";
import type { ExampleSettings } from "@/lib/example";
import { saveExample } from "@/lib/example-load";
import type { HealthFix } from "@/lib/health";
import { processStoredEvent } from "@/lib/queue";
import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { authClient } from "@/lib/supabase/server";
import { db } from "@/lib/supabase/admin";
import { complete, MISSING, missingSetup, ownerDetails, saveDetails } from "@/lib/details";
import { sendTestEmail, senderReady } from "@/lib/email";
import { automationSchema, cleanStep, draftStep, flowProblems, mediaIds, withHttps, type Automation, type Step } from "@/lib/types";
import { archive, unarchive } from "@/lib/archive";
import { looseOf, saveLoose } from "@/lib/loose";
import { CLASH_SHORT, clashOf, type Starter } from "@/lib/clash";
import { liveStarters, otherTriggers, saveTriggers, sortTriggers, withTriggers } from "@/lib/triggers";
import { fileUrl, libraryItem } from "@/lib/library";
import { attachmentType, textProblem } from "@/lib/library-items";
import * as ig from "@/lib/instagram";
import { sendNext } from "@/lib/engine-continue";
import { forgetPerson } from "@/lib/forget";
import { withAccount } from "@/lib/account-scope";
import { accounts, currentAccount } from "@/lib/accounts";
import { accountSize, removeAccount } from "@/lib/remove-account";
import { chooseAccount } from "@/lib/choose-account";
import { saveConnection } from "@/lib/connect";
import { HIDE_COOKIE, MENU_COOKIE, type MenuPlace } from "@/lib/theme";

/** Settings > Hide sensitive data. */
export async function setHide(on: boolean) {
  await requireOwner();
  (await cookies()).set(HIDE_COOKIE, on ? "1" : "0", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
}

/** Settings > Appearance > Menu. */
export async function setMenu(place: MenuPlace) {
  await requireOwner();
  (await cookies()).set(MENU_COOKIE, place === "side" ? "side" : "bottom", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
}

/** The gear on the Overview, and Settings > Overview. */
export async function setMeasures(list: Measure[]): Promise<string | null> {
  await requireOwner();
  const problem = await saveMeasures(list);
  if (!problem) { revalidatePath("/"); revalidatePath("/settings"); }
  return problem;
}

export async function logout() {
  const supabase = await authClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ------------------------------------------------------------------ automations

export async function saveAutomation(id: string | null, json: string): Promise<{ ok: boolean; error?: string; id?: string }> {
  await requireOwner();
  const input = JSON.parse(json);
  const isNew = !id;
  const triggers = sortTriggers([input.trigger_type, ...(Array.isArray(input.also) ? input.also : [])], input.stories);
  if (!triggers) return { ok: false, error: "Choose what starts this automation." };
  // Saving always works, also when it isn't finished. Only something live has to be right.
  const steps = Array.isArray(input.steps) ? input.steps.map((s: Step) => draftStep(cleanStep(s))) : [];
  const loose = Array.isArray(input.loose) ? input.loose.map((s: Step) => draftStep(cleanStep(s))) : [];
  if (loose.includes(null) || loose.length > 200) return { ok: false, error: "The messages that aren't connected yet can't be saved. Remove them and try again." };
  if (steps.includes(null)) return { ok: false, error: `Message ${steps.indexOf(null) + 1} can't be saved. Remove it and add it again.` };
  const parsed = automationSchema.safeParse({ ...input, trigger_type: triggers.trigger_type, name: String(input.name ?? "").trim() || "Untitled automation", resource_url: withHttps(input.resource_url), steps: [] });
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`).join(" ") };
  const row = { ...parsed.data, steps: steps as Step[], keywords: parsed.data.keywords.map((k) => k.trim()).filter(Boolean), updated_at: new Date().toISOString() };
  if (row.active) {
    // One that is live already stays live: only turning it on asks for the settings.
    const { data: before } = id ? await db().from("automations").select("*").eq("id", id).single() : { data: null };
    const problem = problemText(row);
    if (problem) return { ok: false, error: before?.active ? `This is live, so it has to work. ${problem}` : `Can't go live yet. ${problem}` };
    const missing = before?.active ? null : await missingFor(row.steps);
    if (missing) return { ok: false, error: `${missing}.` };
    const live = await liveStarters(db());
    const clash = clashOf({ ...row, ...triggers, id: id ?? "" }, live);
    // Two that were live together already can still be changed.
    if (clash && !(before?.active && clashOf(live.find((x) => x.id === id) ?? { ...row, ...triggers, id: "" }, live)?.id === clash.id)) {
      return { ok: false, error: `${before?.active ? "" : "Can't go live yet. "}${clash.text} Use another keyword, or turn that one off first.` };
    }
  }
  const wait = id ? await savedWait(db()) : await waitHours(db()); // one waiting time for all, from Settings
  if (wait !== null) row.cooldown_hours = wait;
  if (id) {
    const { error } = await db().from("automations").update(row).eq("id", id);
    if (error) return { ok: false, error: error.message };
    if (row.active) await unarchive(id);
  } else {
    const { data, error } = await db().from("automations").insert(row).select("id").single();
    if (error) return { ok: false, error: error.message };
    id = data.id;
  }
  const notStarting = await saveTriggers(db(), id!, triggers);
  if (notStarting) {
    if (isNew) await db().from("automations").delete().eq("id", id!);
    return { ok: false, error: `Not everything was saved. Try again. ${notStarting}` };
  }
  if (Array.isArray(input.loose)) {
    const problem = await saveLoose(id!, loose as Step[]);
    if (problem && isNew) { // nothing half saved: the next try would make a second one
      await db().from("automations").delete().eq("id", id!);
      return { ok: false, error: problem };
    }
    if (problem) return { ok: false, error: `The automation is saved, but the messages that aren't connected yet aren't. ${problem}` };
  }
  revalidatePath("/automations");
  return { ok: true, id: id! };
}

/** For choosing a story. Null = Instagram didn't answer. */
export async function liveStories(): Promise<ig.IgStory[] | null> {
  await requireOwner();
  return ig.listStories().catch(() => null);
}

export async function renameAutomation(id: string, name: string): Promise<string | null> {
  await requireOwner();
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean) return "Give the automation a name.";
  const { error } = await db().from("automations").update({ name: clean, updated_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/automations");
  return error?.message ?? null;
}

export async function toggleAutomation(id: string, active: boolean): Promise<string | null> {
  await requireOwner();
  if (active) {
    const { data } = await db().from("automations").select("*").eq("id", id).single();
    const problem = data && problemText(data as Automation);
    if (problem) return `Can't go live yet. ${problem}`;
    const missing = data && (await missingFor((data as Automation).steps));
    if (missing) return `${missing}.`;
    const clash = data && clashOf((await withTriggers(db(), [data as Starter]))[0], await liveStarters(db()));
    if (clash) return `${CLASH_SHORT}. ${clash.text} Use another keyword, or turn that one off first.`;
  }
  const { error } = await db().from("automations").update({ active, updated_at: new Date().toISOString() }).eq("id", id);
  if (active && !error) await unarchive(id);
  revalidatePath("/automations");
  return error?.message ?? null;
}

async function missingFor(steps: Automation["steps"]) {
  const [details, sender] = await Promise.all([ownerDetails(db()), senderReady()]);
  const m = missingSetup(steps, { details: complete(details), sender });
  return m && MISSING[m].short;
}

function problemText(a: Parameters<typeof flowProblems>[0]) {
  const p = flowProblems(a)[0];
  return p ? (p.step === null ? p.message : `Message ${p.step + 1}: ${p.message}`) : null;
}

export async function duplicateAutomation(id: string) {
  await requireOwner();
  const { data } = await db().from("automations").select("*").eq("id", id).single();
  if (!data) return;
  const { id: _id, created_at: _c, updated_at: _u, ...rest } = data;
  const { data: copy } = await db().from("automations").insert({ ...rest, name: `${rest.name} (copy)`, active: false }).select("id").single();
  const loose = copy ? await looseOf(id).catch(() => []) : [];
  if (loose.length) await saveLoose(copy!.id, loose);
  const extra = copy ? (await otherTriggers(db(), id)).get(id) : undefined;
  if (extra) await saveTriggers(db(), copy!.id, extra);
  revalidatePath("/automations");
}

/** These three return an error text, or null when it worked. The page refreshes itself afterwards, so the card can disappear first. */
export async function deleteAutomation(id: string): Promise<string | null> {
  await requireOwner();
  await Promise.all([saveLoose(id, []), saveTriggers(db(), id, { also: [], stories: [] })]);
  const { error } = await db().from("automations").delete().eq("id", id);
  return error?.message ?? null;
}
export async function archiveAutomation(id: string): Promise<string | null> {
  await requireOwner();
  return archive(id);
}
/** Saves what was changed on the dummy automation (lib/example.ts). */
export async function saveExampleSettings(settings: ExampleSettings): Promise<string | null> {
  await requireOwner();
  const problem = await saveExample(settings);
  if (!problem) revalidatePath("/automations", "layout");
  return problem;
}
export async function unarchiveAutomation(id: string): Promise<string | null> {
  await requireOwner();
  return unarchive(id);
}

/** Posts & Reels: lets a live automation answer comments on one more post. */
export async function addPostToAutomation(id: string, mediaId: string): Promise<string | null> {
  await requireOwner();
  const { data, error } = await db().from("automations").select("media_id").eq("id", id).single();
  if (error) return error.message;
  const ids = mediaIds(data);
  if (data.media_id && !ids.includes(mediaId)) {
    const { error: e } = await db().from("automations").update({ media_id: [...ids, mediaId].join(","), updated_at: new Date().toISOString() }).eq("id", id);
    if (e) return e.message;
  }
  revalidatePath("/posts");
  return null;
}

// ------------------------------------------------------------------ contacts (GDPR)

/** Returns an error text, or null when it worked. The page refreshes itself afterwards, so the row can fold away first. */
export async function deleteContact(id: string): Promise<string | null> {
  await requireOwner();
  const { data, error } = await db().from("contacts").select("igsid").eq("id", id).maybeSingle();
  if (error) return error.message;
  return data ? forgetPerson(data.igsid) : null; // gone already
}

export async function updateContact(id: string, formData: FormData): Promise<string | null> {
  await requireOwner();
  const email = String(formData.get("email") || "").trim().toLowerCase() || null;
  const tags = String(formData.get("tags") || "").split(",").map((t) => t.trim()).filter(Boolean);
  const newsletter_status = String(formData.get("newsletter_status") || "none");
  if (!(newsletter_status in MAY_EMAIL)) return "Choose if you may email them.";
  // A "Yes" the owner fills in needs a date too, and must not look like an answer from the chat.
  const { data: before, error: unread } = await db().from("contacts").select("newsletter_status").eq("id", id).maybeSingle();
  if (unread) return unread.message;
  const byHand = newsletter_status === "subscribed" && before?.newsletter_status !== "subscribed" ? { newsletter_consent_at: new Date().toISOString(), newsletter_consent_text: "Filled in by hand, not asked in the chat" } : {};
  const { error } = await db().from("contacts").update({ email, tags, newsletter_status, ...byHand }).eq("id", id);
  revalidatePath(`/contacts/${id}`);
  return error?.message ?? null;
}

// ------------------------------------------------------------------ inbox

/** Sends a typed reply. The message is saved either way; replaces = the failed one that is tried again. */
function whyNotSent(e: unknown) {
  const late = e instanceof ig.IgError && (e.subcode === 2534022 || e.code === 10);
  return late ? "Instagram only allows replies within 24 hours of their last message." : e instanceof Error ? e.message : String(e);
}

/** Sends something from the library in a chat. text = the message as edited before sending. */
export async function sendLibraryItem(contactId: string, itemId: string, text: string, replaces?: number): Promise<{ id?: number; error?: string }> {
  await requireOwner();
  text = text.trim();
  const [{ data: c }, item] = await Promise.all([db().from("contacts").select("igsid").eq("id", contactId).single(), libraryItem(itemId).catch(() => null)]);
  if (!c) return { error: "This contact no longer exists." };
  if (!item) return { error: "This is no longer in your library." };
  const problem = textProblem(item, text);
  if (problem) return { error: problem };

  const to = { id: c.igsid as string };
  const log = async (row: { text: string | null; mid?: string; payload: object }) =>
    (await db().from("messages").insert({ contact_id: contactId, direction: "out", ...row, payload: { manual: true, library: itemId, ...row.payload } }).select("id").single()).data?.id as number | undefined;
  const type = item.kind === "file" && item.send_as === "file" ? attachmentType(item.file) : null;
  const buttons: ig.Button[] = !type && item.href ? [{ type: "web_url", title: item.button_label || "Open it", url: item.href }] : [];
  const attachments = type ? [{ type, payload: { url: item.href!, title: item.title } }] : undefined;

  let id: number | undefined;
  let error: string | undefined;
  let textLeft: string | null = text || null; // what still has to be sent, for "Try again"
  try {
    if (type) {
      const url = await fileUrl(item.file!.path);
      if (text) {
        const mid = (await ig.sendText(to, text)).message_id;
        textLeft = null;
        id = await log({ text, mid, payload: {} });
      }
      const mid = (await ig.sendAttachment(to, type, url)).message_id;
      id = await log({ text: null, mid, payload: { attachments } });
    } else {
      const mid = (buttons.length ? await ig.sendButtons(to, text, buttons) : await ig.sendText(to, text)).message_id;
      id = await log({ text, mid, payload: buttons.length ? { buttons } : {} });
    }
  } catch (e) {
    error = whyNotSent(e);
    id = await log({ text: textLeft, payload: { failed: true, error, ...(attachments ? { attachments } : {}), ...(buttons.length ? { buttons } : {}) } });
  }
  if (replaces) await db().from("messages").delete().eq("id", replaces).eq("contact_id", contactId).eq("payload->>failed", "true");
  revalidatePath("/inbox");
  return { id, error };
}

export async function sendManualReply(contactId: string, text: string, replaces?: number): Promise<{ id?: number; error?: string }> {
  await requireOwner();
  text = text.trim();
  const { data: c } = await db().from("contacts").select("igsid").eq("id", contactId).single();
  if (!c || !text) return { error: "This contact no longer exists." };
  let error: string | undefined;
  let mid: string | undefined;
  try {
    mid = (await ig.sendText({ id: c.igsid }, text)).message_id;
  } catch (e) {
    error = whyNotSent(e);
  }
  const { data } = await db().from("messages").insert({ contact_id: contactId, direction: "out", text, mid, payload: { manual: true, ...(error ? { failed: true, error } : {}) } }).select("id").single();
  if (replaces) await db().from("messages").delete().eq("id", replaces).eq("contact_id", contactId).eq("payload->>failed", "true");
  revalidatePath("/inbox");
  return { id: data?.id, error };
}

/** Inbox: the owner sends the next message of the automation, for someone whose conversation stopped. */
export async function sendNextMessage(contactId: string, key: string): Promise<{ error?: string }> {
  await requireOwner();
  const run = await sendNext(String(contactId), String(key));
  revalidatePath("/inbox");
  if (!run) return { error: "This conversation has moved on already." };
  if (run.status === "failed") return { error: whyNotSent(new Error((run as { error?: string }).error || "Instagram didn't accept it.")) };
  if (run.waiting_for === "retry") return { error: "Instagram is busy. The app tries again by itself in 2 minutes." };
  return {};
}

// ------------------------------------------------------------------ settings

/** A new Instagram token, for this account or for another one (add). Only saved when Instagram accepts it. */
export async function saveToken(formData: FormData) {
  await requireOwner();
  const token = String(formData.get("access_token") || "").trim();
  if (!token) redirect(`/settings?error=${encodeURIComponent("Paste a token first.")}`);
  let problem: string | undefined;
  try {
    await saveConnection(token, false);
  } catch (e) {
    problem = `Not saved: ${e instanceof Error ? e.message : e}`;
  }
  if (problem) redirect(`/settings?error=${encodeURIComponent(problem)}`);
  revalidateTag(ig.IG_CACHE_TAG, { expire: 0 }); // new token or account: show it right away
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

/** Settings > Instagram accounts > Add account. The window stays open, so it gets an answer instead of another page. */
export async function addAccount(token: string): Promise<{ id: number; name: string; problem?: string } | { error: string }> {
  await requireOwner();
  if (typeof token !== "string" || !token.trim()) return { error: "Paste the code first." };
  try {
    const { account, username } = await saveConnection(token.trim(), true);
    revalidateTag(ig.IG_CACHE_TAG, { expire: 0 });
    const problem = await withAccount(account, ig.subscribeApp).then(() => undefined, (e) => String(e));
    return { id: account, name: username, problem };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** What is in an account, before it is removed. */
export async function sizeOfAccount(id: number) {
  await requireOwner();
  return (await accounts()).some((a) => a.id === id) ? accountSize(id) : null;
}

/** Settings > Instagram accounts > the bin. Returns an error text, or else whether everything is deleted already. */
export async function removeInstagramAccount(id: number): Promise<{ error: string } | { finished: boolean }> {
  await requireOwner();
  try {
    const here = await currentAccount();
    const finished = await removeAccount(id);
    if (here === id) await chooseAccount((await accounts(true))[0].id);
    revalidateTag(ig.IG_CACHE_TAG, { expire: 0 });
    return { finished };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** After how many days old contacts are deleted. Never fewer than 30, also when something odd is sent: 0 would delete everybody. */
const cleanDays = (raw: unknown) => { const n = Math.round(Number(raw || 730)); return Number.isFinite(n) ? Math.min(3650, Math.max(30, n)) : 730; };

/** Every topic in Settings has its own form: only what is in that form is saved, the rest stays as it was. */
export async function saveSettings(formData: FormData) {
  await requireOwner();
  const get = (k: string) => {
    const v = formData.get(k);
    return v === null ? undefined : String(v).trim() || null;
  };
  const patch: Record<string, unknown> = {
    email_from: get("email_from"),
    email_reply_to: get("email_reply_to"),
    retention_days: formData.has("retention_days") ? cleanDays(get("retention_days")) : undefined,
    global_pause: formData.has("wait_hours") ? formData.get("global_pause") === "on" : undefined, // a switch that is off isn't sent, so look at what stands next to it
    updated_at: new Date().toISOString(),
  };
  const { error } = await db().from("settings").update(patch).eq("id", 1);
  if (error) redirect(`/settings?error=${encodeURIComponent(`Not saved: ${error.message}`)}`);
  const detailsError = formData.has("details_name") && await saveDetails(db(), { name: get("details_name"), email: get("details_email"), address: get("details_address") });
  if (detailsError) redirect(`/settings?error=${encodeURIComponent(`Your details are not saved: ${detailsError}`)}`);
  const wait = cleanWait(get("wait_hours"));
  const waitError = wait === null ? null : await saveWait(db(), wait);
  if (waitError) redirect(`/settings?error=${encodeURIComponent(`Waiting time not saved: ${waitError}`)}`);
  ig.clearCredsCache();
  revalidateTag(ig.IG_CACHE_TAG, { expire: 0 }); // new token or account: show it right away
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

/** Only to the owner's own login address. */
export async function testEmail() {
  const { email } = await requireOwner();
  const problem = await sendTestEmail(email).catch((e) => String(e));
  redirect(problem ? `/settings?error=${encodeURIComponent(`The test email wasn't sent: ${problem}`)}` : "/settings?tested=1");
}

export async function subscribeWebhooks() {
  await requireOwner();
  try {
    await ig.subscribeApp();
  } catch (e) {
    redirect(`/settings?error=${encodeURIComponent(String(e))}`);
  }
  redirect("/settings?subscribed=1");
}

/** The "Fix it now" / "Try again" buttons of the health check. Returns an error text, or null when it worked. */
export async function fixHealth(kind: HealthFix): Promise<string | null> {
  await requireOwner();
  try {
    if (kind === "subscribe") await ig.subscribeApp();
    else {
      const { data } = await db().from("webhook_events").select("id").is("processed_at", null).order("id").limit(30);
      for (const r of data || []) await processStoredEvent(r.id);
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
