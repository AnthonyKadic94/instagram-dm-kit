import "server-only";
import { db } from "./supabase/admin";
import * as ig from "./instagram";
import { personVars } from "./variables";
import type { Automation, Contact, Run } from "./types";

/* What the engine reads and writes: contacts, conversations ("runs"), messages and events. */

export async function settings() {
  const { data } = await db().from("settings").select("*").eq("id", 1).single();
  return data as { global_pause: boolean; ig_user_id: string | null; ig_username: string | null } | null;
}

export async function track(type: string, o: { automation_id?: string | null; contact_id?: string | null; run_id?: string | null; media_id?: string | null; meta?: Record<string, unknown> } = {}) {
  await db().from("events").insert({ type, ...o, meta: o.meta || {} });
}

/** For the numbers: someone who gets a message for the second time already counted. */
export async function trackOnce(run: Run, type: string, meta: Record<string, unknown> = {}, same: Record<string, unknown> = {}) {
  if (run.data?.again) {
    const { data } = await db().from("events").select("id").eq("run_id", run.id).eq("type", type).contains("meta", same).limit(1);
    if (data?.length) return;
  }
  await track(type, { automation_id: run.automation_id, contact_id: run.contact_id, run_id: run.id, media_id: run.media_id, meta });
}

export async function upsertContact(igsid: string, patch: Record<string, unknown> = {}): Promise<Contact> {
  const now = new Date().toISOString();
  const { data: existing } = await db().from("contacts").update({ ...stripNulls(patch), last_interaction_at: now }).eq("igsid", igsid).select("*").maybeSingle();
  if (existing) return existing as Contact;
  const { data, error } = await db().from("contacts").insert({ igsid, ...stripNulls(patch), last_interaction_at: now }).select("*").single();
  if (error) {
    // race with a parallel insert: read it back
    const { data: again } = await db().from("contacts").select("*").eq("igsid", igsid).single();
    return again as Contact;
  }
  return data as Contact;
}

export function stripNulls(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
}

export async function logMessage(contactId: string, direction: "in" | "out", text: string | null, payload?: unknown, mid?: string) {
  await db().from("messages").insert({ contact_id: contactId, direction, text, payload: payload ?? null, mid: mid ?? null });
}

export function vars(contact: Contact, automation: Automation) {
  return {
    ...personVars(contact),
    email: contact.email || "",
    resource_title: automation.resource_title || "the resource",
    resource_url: automation.resource_url || "",
  };
}

export const pb = (runId: string, action: string) => `RUN:${runId}:${action}`;

export type Loaded = { run: Run; automation: Automation; contact: Contact };

export async function loadRun(runId: string): Promise<Loaded | null> {
  const { data: run } = await db().from("runs").select("*").eq("id", runId).maybeSingle();
  if (!run) return null;
  const [{ data: automation }, { data: contact }] = await Promise.all([
    db().from("automations").select("*").eq("id", run.automation_id).single(),
    db().from("contacts").select("*").eq("id", run.contact_id).single(),
  ]);
  if (!automation || !contact) return null;
  return { run: run as Run, automation: automation as Automation, contact: contact as Contact };
}

/** Moves a waiting run to step `to` (nextStep or afterChoice), exactly once (protects against double taps / duplicate webhooks). Gives the run as it is now, or null when someone else was first. */
export async function claimAdvance(run: Run, to: number, extra: Record<string, unknown> = {}): Promise<Run | null> {
  const { data } = await db()
    .from("runs")
    .update({ step_index: to, status: "active", waiting_for: null, attempts: 0, updated_at: new Date().toISOString(), ...extra })
    .eq("id", run.id)
    .eq("step_index", run.step_index)
    .eq("status", run.status)
    .select("*");
  return (data?.[0] as Run | undefined) ?? null;
}

export async function wait(run: Run, waitingFor: string, extra: Record<string, unknown> = {}) {
  await db().from("runs").update({ status: "waiting", waiting_for: waitingFor, updated_at: new Date().toISOString(), ...extra }).eq("id", run.id);
}

export type WithCustom = { custom?: Record<string, string> | null };

/** No name yet, or a picture link that may have expired (Instagram's links work for a few days). */
export function profileIsOld(c: { username: string | null } & WithCustom) {
  const at = c.custom?.pic_at;
  return !c.username || !at || Date.now() - Date.parse(at) > 24 * 3600_000;
}

/** Gets name, picture and follow status from Instagram. Only works for people who messaged us. */
export async function refreshProfile(contact: Pick<Contact, "id" | "igsid">) {
  try {
    const [p, { data: now }] = await Promise.all([ig.getProfile(contact.igsid), db().from("contacts").select("custom").eq("id", contact.id).single()]);
    const patch = {
      ...stripNulls({ username: p.username, name: p.name, is_follower: p.is_user_follow_business, follower_checked_at: new Date().toISOString() }),
      custom: { ...((now as WithCustom | null)?.custom || {}), pic: p.profile_pic || "", pic_at: new Date().toISOString() },
    };
    await db().from("contacts").update(patch).eq("id", contact.id);
    Object.assign(contact, patch);
    return p;
  } catch {
    return null;
  }
}

/** true / false, or null when Instagram won't tell us. */
export async function checkFollow(contact: Contact): Promise<boolean | null> {
  const p = await refreshProfile(contact);
  if (!p || typeof p.is_user_follow_business !== "boolean") return null;
  return p.is_user_follow_business;
}
