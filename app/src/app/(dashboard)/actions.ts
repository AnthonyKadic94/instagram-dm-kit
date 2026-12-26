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
import { automationSchema, flowProblems, mediaIds, startsRight, type Automation } from "@/lib/types";
import { archive, unarchive } from "@/lib/archive";
import { fileUrl, libraryItem } from "@/lib/library";
import { attachmentType, textProblem } from "@/lib/library-items";
import * as ig from "@/lib/instagram";
import { forgetPerson } from "@/lib/forget";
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
  input.resource_url = withHttps(input.resource_url);
  for (const s of input.steps || []) {
    s.link_url = withHttps(s.link_url);
    if (!s.link_url) delete s.link_url;
    if (!s.link_label) delete s.link_label;
    for (const b of s.more_buttons || []) {
      b.link_url = withHttps(b.link_url);
      if (!b.link_url) delete b.link_url;
    }
  }
  const parsed = automationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map(issueText).join(" ") };
  const row = { ...parsed.data, keywords: parsed.data.keywords.map((k) => k.trim()).filter(Boolean), updated_at: new Date().toISOString() };
  if (!startsRight(row)) return { ok: false, error: "Start with a First message, or with a Follow check and then a First message. Instagram allows only one DM until the person taps a button or replies." };
  if (row.match_mode !== "any" && row.keywords.length === 0) return { ok: false, error: "Add at least one keyword (or choose 'any text')." };
  if (row.active) {
    const problem = problemText(row);
    if (problem) return { ok: false, error: `Can't go live yet. ${problem}` };
    // One that is live already stays live: only turning it on asks for this.
    const { data: before } = id ? await db().from("automations").select("active").eq("id", id).single() : { data: null };
    const missing = before?.active ? null : await missingFor(row.steps);
    if (missing) return { ok: false, error: `${missing}.` };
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
  revalidatePath("/automations");
  return { ok: true, id: id! };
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
    const { data } = await db().from("automations").select("trigger_type, steps, resource_url, media_id").eq("id", id).single();
    const problem = data && problemText(data as Automation);
    if (problem) return `Can't go live yet. ${problem}`;
    const missing = data && (await missingFor((data as Automation).steps));
    if (missing) return `${missing}.`;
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

function issueText(i: { path: PropertyKey[]; message: string }) {
  const [root, index, field] = i.path;
  const names: Record<string, string> = { text: "write the message text.", button_label: "give the button a name (max 20 characters).", link_label: "the button name can be max 20 characters.", link_url: "the link is not valid.", more_buttons: "check the names (max 20 characters) and links of the buttons.", tag: "fill in the tag." };
  if (root === "steps" && typeof index === "number") return `Message ${index + 1}: ${names[String(field)] ?? `${String(field)}: ${i.message}`}`;
  return root === "name" ? "Give the automation a name." : `${i.path.join(".")}: ${i.message}`;
}

/** "drive.google.com/x" → "https://drive.google.com/x" */
function withHttps(url: unknown) {
  const u = typeof url === "string" ? url.trim() : "";
  return !u || /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
}

export async function duplicateAutomation(id: string) {
  await requireOwner();
  const { data } = await db().from("automations").select("*").eq("id", id).single();
  if (!data) return;
  const { id: _id, created_at: _c, updated_at: _u, ...rest } = data;
  await db().from("automations").insert({ ...rest, name: `${rest.name} (copy)`, active: false });
  revalidatePath("/automations");
}

/** These three return an error text, or null when it worked. The page refreshes itself afterwards, so the card can disappear first. */
export async function deleteAutomation(id: string): Promise<string | null> {
  await requireOwner();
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

// ------------------------------------------------------------------ settings

/** A new Instagram token. Only saved when Instagram accepts it. */
export async function saveToken(formData: FormData) {
  await requireOwner();
  const token = String(formData.get("access_token") || "").trim();
  if (!token) redirect(`/settings?error=${encodeURIComponent("Paste a token first.")}`);
  let me;
  try {
    me = await ig.getTokenAccount(token);
  } catch (e) {
    redirect(`/settings?error=${encodeURIComponent(`Token check failed: ${String(e)}`)}`);
  }
  // Unified Login system-user tokens don't expire.
  const { error } = await db().from("settings").update({ access_token: token, ig_user_id: me.id, ig_username: me.username, token_expires_at: null, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) redirect(`/settings?error=${encodeURIComponent(`Not saved: ${error.message}`)}`);
  ig.clearCredsCache();
  revalidateTag(ig.IG_CACHE_TAG, { expire: 0 }); // new token or account: show it right away
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

export async function saveSettings(formData: FormData) {
  await requireOwner();
  const get = (k: string) => {
    const v = formData.get(k);
    return v === null ? undefined : String(v).trim() || null;
  };
  const patch: Record<string, unknown> = {
    email_from: get("email_from"),
    email_reply_to: get("email_reply_to"),
    retention_days: Number(get("retention_days") || 730),
    global_pause: formData.get("global_pause") === "on",
    updated_at: new Date().toISOString(),
  };
  const { error } = await db().from("settings").update(patch).eq("id", 1);
  if (error) redirect(`/settings?error=${encodeURIComponent(`Not saved: ${error.message}`)}`);
  const detailsError = await saveDetails(db(), { name: get("details_name"), email: get("details_email"), address: get("details_address") });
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
