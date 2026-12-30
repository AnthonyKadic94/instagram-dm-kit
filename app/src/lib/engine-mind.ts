import "server-only";
import { db } from "./supabase/admin";
import { loadRun, type Loaded } from "./engine-data";
import { sameWords } from "./replies";
import { choices, type Contact, type Run, type Step } from "./types";

/* The buttons stay in the chat, so people tap them again: they change their mind about emails, or want to see the link once more.
   One rule for all of it: the last button they tap counts, and the conversation goes on from that message. */

const BUTTON_OF: Record<string, Step["type"]> = { OPEN: "opening_dm", NEXT: "message", FOLLOWED: "follow_gate", SKIP_EMAIL: "ask_email", NL_YES: "newsletter_optin", NL_NO: "newsletter_optin" };
const WAITS_FOR: Partial<Record<Step["type"], string>> = { opening_dm: "open", message: "next", follow_gate: "follow", ask_email: "email", newsletter_optin: "newsletter" };
const isButtonOf = (step: Step | undefined, action: string) => !!step && (action.startsWith("PICK.") ? action.split(".")[1] === step.id : step.type === BUTTON_OF[action]);

/** The words on the buttons of a message that make the conversation go on. */
export const words = (s: Step) => (s.type === "follow_gate" ? [s.confirm_button_label] : s.type === "ask_email" ? [s.skip_label] : choices(s).filter((c) => c.action === "next").map((c) => c.label));
export const says = (s: Step, text: string) => words(s).some((w) => sameWords(w, text));

/** The message this button belongs to, or -1. With several of a kind the words on the button tell which; else it is the one they are at, or the last. */
export function messageOf(steps: Step[], now: number, action: string, title?: string | null): number {
  const all = steps.flatMap((s, i) => (isButtonOf(s, action) ? [i] : []));
  const same = title ? all.filter((i) => says(steps[i], title)) : [];
  const list = same.length ? same : all;
  return list.includes(now) ? now : list.at(-1) ?? -1;
}

const DOUBLE_TAP = 10_000;
/** Moved on only seconds ago: this is a double tap, not somebody who wants to see it again. */
export const justMoved = (run: Run) => run.status !== "expired" && Date.now() - Date.parse((run as Run & { updated_at: string }).updated_at) < DOUBLE_TAP;

/** Back to this message, as if it waits for an answer again. Null when something else happened in the meantime. */
export async function rewind({ run, automation, contact }: Loaded, to: number): Promise<Loaded | null> {
  const data = { ...run.data, again: true, no_email: false };
  const { data: rows } = await db()
    .from("runs")
    .update({ status: "waiting", step_index: to, waiting_for: WAITS_FOR[automation.steps[to].type], resume_at: null, attempts: 0, data, updated_at: new Date().toISOString() })
    .eq("id", run.id)
    .eq("step_index", run.step_index)
    .eq("status", run.status)
    .select("*");
  return rows?.[0] ? { run: rows[0] as Run, automation, contact } : null;
}

/** Someone who taps both buttons quickly: the first answer is still being sent. Wait for that, or the two get mixed up. */
export async function whenSent(loaded: Loaded): Promise<Loaded> {
  let now = loaded;
  for (let i = 0; i < 10 && now.run.status === "active"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    now = (await loadRun(loaded.run.id)) ?? now;
  }
  return now;
}

/** Their yes, with the exact words they said yes to. */
export async function saveConsent(contact: Contact, text: string) {
  const consent = { newsletter_status: "subscribed" as const, newsletter_consent_at: new Date().toISOString(), newsletter_consent_text: text };
  await db().from("contacts").update(consent).eq("id", contact.id);
  Object.assign(contact, consent);
}

export async function takeBackConsent(contact: Contact) {
  const none = { newsletter_status: "none" as const, newsletter_consent_at: null, newsletter_consent_text: null };
  await db().from("contacts").update(none).eq("id", contact.id);
  Object.assign(contact, none);
}
