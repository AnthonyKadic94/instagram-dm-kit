import "server-only";
import { db } from "./supabase/admin";
import { fill } from "./variables";
import { claimAdvance, loadRun, track, vars, type Loaded } from "./engine-data";
import { justMoved, messageOf, rewind, says, takeBackConsent } from "./engine-mind";
import { executeRun } from "./engine-run";
import { sameWords } from "./replies";
import { afterChoice, insteadOfEmail, nextStep, pathChoices, pathOf, splits, type Contact, type Run, type Step } from "./types";

/* The owner sends the next message, for someone whose conversation stopped: with "Send next" in the inbox, or from the chat in
   Instagram itself, by sending the words of a button there. */

/** label = the button this follows, when there is more than one way to go on. */
export type NextMessage = { key: string; label?: string; text: string };
type Way = { key: string; label?: string; to: number; data?: { no_email: true } };

const DAY = 24 * 3600_000;
/** Instagram only lets us write within a day of their last message. */
const mayWrite = (c: Contact) => !!c.last_inbound_at && Date.now() - Date.parse(c.last_inbound_at) < DAY;

/** Their last conversation, when Instagram lets us write. */
async function last(contactId: string): Promise<Loaded | null> {
  const { data } = await db().from("runs").select("id").eq("contact_id", contactId).order("started_at", { ascending: false }).limit(1);
  const loaded = data?.[0] ? await loadRun(data[0].id) : null;
  return loaded && mayWrite(loaded.contact) ? loaded : null;
}

/** The same, when it waits for an answer from them. */
async function stopped(contactId: string): Promise<Loaded | null> {
  const loaded = await last(contactId);
  if (!loaded) return null;
  const { status, waiting_for } = loaded.run;
  return ["waiting", "expired"].includes(status) && ["open", "next", "follow", "newsletter", "email"].includes(waiting_for ?? "") ? loaded : null;
}

/** Where it can go on. Nobody says yes to emails for someone else: past those questions it goes on without their email. */
function ways({ run, automation: { steps } }: Loaded): Way[] {
  const at = run.step_index, step = steps[at];
  if (!step) return [];
  if (step.type === "follow_gate") return [{ key: "", to: afterChoice(steps, at, "new") }];
  if (step.type === "newsletter_optin") return [{ key: "", to: afterChoice(steps, at, "no"), data: { no_email: true } }];
  if (step.type === "ask_email") {
    const question = steps.slice(0, at).map((s) => s.type).lastIndexOf("newsletter_optin");
    return [{ key: "", to: question < 0 ? nextStep(steps, at) : insteadOfEmail(steps, question, at), data: { no_email: true } }];
  }
  if (splits(step)) return pathChoices(step).map((c) => ({ key: c.key, label: c.label, to: afterChoice(steps, at, c.key) }));
  return [{ key: "", to: nextStep(steps, at) }];
}

/** The first message they get on this way, or nothing when the conversation just ends. */
function firstText({ automation, contact, run }: Loaded, way: Way): string | undefined {
  const { steps } = automation;
  const silent = (s: Step) => s.type === "tag" || s.type === "delay" || (s.type === "ask_email" && (!!contact.email || !!way.data || !!run.data?.no_email));
  let i = way.to;
  while (steps[i] && silent(steps[i])) i = nextStep(steps, i);
  const s = steps[i];
  return s && "text" in s ? fill(s.text, vars(contact, automation)) : undefined;
}

/** What the owner can send now. Empty when nothing is waiting, or when Instagram wouldn't allow it. */
export async function nextMessages(contactId: string): Promise<NextMessage[]> {
  const loaded = await stopped(contactId);
  return loaded ? ways(loaded).flatMap((w) => { const text = firstText(loaded, w); return text ? [{ key: w.key, label: w.label, text }] : []; }) : [];
}

/** Sends it, and lets the conversation go on from there. Gives the conversation as it is afterwards, or null when there was nothing to send. */
export async function sendNext(contactId: string, key: string): Promise<Run | null> {
  const loaded = await stopped(contactId);
  return loaded && go(loaded, ways(loaded).find((w) => w.key === key));
}

/** Finished already, and the owner wants to send something again: back to the message with this button. */
async function finished(contactId: string, find: (steps: Step[]) => number): Promise<Loaded | null> {
  const loaded = await last(contactId);
  if (!loaded || loaded.run.status !== "completed" || justMoved(loaded.run)) return null;
  const at = find(loaded.automation.steps);
  return at < 0 ? null : rewind(loaded, at);
}

/**
 * The owner wrote something in the chat in Instagram. Exactly the words of a button, of the message they are at or of an earlier
 * one: that counts as tapping it for them. Where it splits, only its own buttons say which way.
 */
export async function ownerWrote(igsid: string, text: string) {
  const { data: contact } = await db().from("contacts").select("id").eq("igsid", igsid).maybeSingle();
  if (!contact) return;
  const now = await stopped(contact.id);
  const loaded = now ?? (await finished(contact.id, (steps) => steps.map((s) => says(s, text)).lastIndexOf(true)));
  if (!loaded) return;
  const list = ways(loaded);
  const { steps } = loaded.automation;
  if (list.length > 1) await go(loaded, list.find((w) => sameWords(w.label ?? "", text)));
  else if (steps.slice(0, loaded.run.step_index + 1).some((s) => says(s, text))) await go(loaded, list[0]);
}

/** The owner tapped a button in the chat themself, should Instagram report that. */
export async function ownerTapped({ contact }: Loaded, action: string, title: string | null) {
  const loaded = (await stopped(contact.id)) ?? (await finished(contact.id, (steps) => messageOf(steps, -1, action, title)));
  if (!loaded) return;
  const list = ways(loaded);
  await go(loaded, list.length > 1 ? list.find((w) => action === `PICK.${pathOf(loaded.automation.steps[loaded.run.step_index], w.key)}`) : list[0]);
}

async function go(loaded: Loaded, way: Way | undefined): Promise<Run | null> {
  if (!way || !firstText(loaded, way)) return null;
  const { run, automation, contact } = loaded;
  const moved = await claimAdvance(run, way.to, { data: { ...run.data, opened: true, ...way.data } });
  if (!moved) return null; // they tapped it themselves, right now
  // They wrote to us, so the first DM was answered. The tap itself isn't counted: it wasn't theirs.
  if (!run.data?.opened) await track("opened", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id });
  if (way.data && !contact.email) await takeBackConsent(contact); // a yes without an address: a next automation asks again
  await executeRun(run.id, { run: moved, automation, contact });
  return (await loadRun(run.id))?.run ?? null;
}
