import "server-only";
import { db } from "./supabase/admin";
import { fill } from "./variables";
import { gaveConsent } from "./contacts";
import { claimAdvance, loadRun, track, vars, type Loaded } from "./engine-data";
import { sendText } from "./engine-send";
import { executeRun } from "./engine-run";
import { insteadOfEmail, nextStep, splits, stepsAfter, type Contact, type Run, type Step } from "./types";

/* "Do you want my emails?": someone taps the other button after all. The buttons stay in the chat, so the last tap counts. */

type Question = Extract<Step, { type: "newsletter_optin" }>;

/** Where someone was who had said no and says yes afterwards. They only still have to leave their email; after that they are back here. */
type Back = Pick<Run, "step_index" | "status" | "waiting_for" | "resume_at">;
export const wasElsewhere = (run: Run) => !!run.data?.back;

/** Back to where they were before they were asked for their email again. Nothing is sent twice. */
export async function goBack(run: Run) {
  const { back, ...data } = run.data as { back: Back };
  await db().from("runs").update({ ...back, data, attempts: 0, updated_at: new Date().toISOString() }).eq("id", run.id).eq("step_index", run.step_index).eq("status", run.status);
}

const BUTTON_OF: Record<string, Step["type"]> = { OPEN: "opening_dm", NEXT: "message", FOLLOWED: "follow_gate", SKIP_EMAIL: "ask_email", NL_YES: "newsletter_optin", NL_NO: "newsletter_optin" };
/** Is this one of the buttons of this message? */
export const isButtonOf = (step: Step | undefined, action: string) => !!step && (action.startsWith("PICK.") ? action.split(".")[1] === step.id : step.type === BUTTON_OF[action]);

/** Asked for their email again, but this button belongs to the message they were at. */
export function belongsToBack(run: Run, steps: Step[], action: string) {
  const back = run.data?.back as Back | undefined;
  return back?.status === "waiting" && isButtonOf(steps[back.step_index], action);
}

/** The email question is answered, skipped or given up. False when another message was first. */
export async function afterEmail({ run, automation, contact }: Loaded): Promise<boolean> {
  if (wasElsewhere(run)) return goBack(run).then(() => true);
  const moved = await claimAdvance(run, nextStep(automation.steps, run.step_index));
  if (moved) await executeRun(run.id, { run: moved, automation, contact });
  return !!moved;
}

/** Their yes, with the exact words they said yes to. */
export async function saveConsent(contact: Contact, words: string) {
  const consent = { newsletter_status: "subscribed" as const, newsletter_consent_at: new Date().toISOString(), newsletter_consent_text: words };
  await db().from("contacts").update(consent).eq("id", contact.id);
  Object.assign(contact, consent);
}

export async function takeBackConsent(contact: Contact) {
  const none = { newsletter_status: "none" as const, newsletter_consent_at: null, newsletter_consent_text: null };
  await db().from("contacts").update(none).eq("id", contact.id);
  Object.assign(contact, none);
}

/** Someone who taps both buttons quickly: the first answer is still being sent. Wait for that, or the two get mixed up. */
async function whenSent(loaded: Loaded): Promise<Loaded> {
  let now = loaded;
  for (let i = 0; i < 10 && now.run.status === "active"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    now = (await loadRun(loaded.run.id)) ?? now;
  }
  return now;
}

/** Past the question already, and now the answer changes. False when there is nothing to change. */
export async function changeMind(given: Loaded, yes: boolean): Promise<boolean> {
  const loaded = await whenSent(given);
  const { run, automation, contact } = loaded;
  const { steps } = automation;
  const at = steps.slice(0, run.step_index).map((s) => s.type).lastIndexOf("newsletter_optin");
  if (at < 0) return false;
  const question = steps[at] as Question;
  const asking = steps[run.step_index]?.type === "ask_email";
  // The same button again. Only after a day the email question is asked once more: it is far up in the chat by then.
  const again = gaveConsent(contact.newsletter_status) === yes;
  if (again && !(yes && asking && run.status === "expired")) return false;

  if (!again) {
    if (yes) await saveConsent(contact, question.text);
    else await takeBackConsent(contact);
    // One answer per person in the results: the last one.
    await db().from("events").delete().eq("run_id", run.id).eq("type", yes ? "newsletter_declined" : "newsletter_optin");
    await track(yes ? "newsletter_optin" : "newsletter_declined", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id });
  }
  const reply = async (text?: string) => { if (text) await sendText(contact, fill(text, vars(contact, automation))); };
  const goOn = async (to: number, data: Record<string, unknown>) => {
    const moved = await claimAdvance(run, to, { data: { ...run.data, ...data }, resume_at: null });
    if (moved) await executeRun(run.id, { run: moved, automation, contact });
  };
  const remember = (no_email: boolean) => db().from("runs").update({ data: { ...run.data, no_email } }).eq("id", run.id);
  const busy = run.status === "active"; // still sending: the answer is saved, the conversation goes its own way
  const emailAhead = stepsAfter(steps, run.step_index).some((s) => s.type === "ask_email");

  if (!yes) {
    await reply(question.no_reply);
    if (busy) return true;
    if (wasElsewhere(run)) await goBack(run);
    else if (asking) await goOn(insteadOfEmail(steps, at, run.step_index), { no_email: true }); // what they came for, without the email
    else if (emailAhead) await remember(true);
    return true;
  }

  if (busy) return true;
  if (asking) await goOn(run.step_index, { no_email: false });
  else {
    const ask = stepsAfter(steps, at, splits(question) ? "yes" : undefined).find((s) => s.type === "ask_email");
    if (contact.email || !ask || emailAhead) {
      if (emailAhead) await remember(false);
      await reply(question.yes_reply);
    } else {
      const back: Back = { step_index: run.step_index, status: run.status === "expired" ? "waiting" : run.status, waiting_for: run.waiting_for, resume_at: run.resume_at };
      await goOn(steps.indexOf(ask), { no_email: false, back });
    }
  }
  return true;
}
