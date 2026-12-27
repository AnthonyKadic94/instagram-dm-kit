import "server-only";
import { firstAccountOnly } from "./accounts";
import * as ig from "./instagram";
import { appUrl } from "./email";
import { fill } from "./variables";
import { logMessage, pb, track, vars } from "./engine-data";
import { choices, pathOf, PLAIN_TEXT_MAX, splits, type Automation, type Contact, type Run, type Step } from "./types";

/* Sending DMs. Everything sent is also saved for the inbox. */

export async function sendText(contact: Contact, text: string, recipient?: ig.Recipient) {
  try {
    const r = await ig.sendText(recipient || { id: contact.igsid }, text);
    await logMessage(contact.id, "out", text, undefined, r.message_id);
  } catch (e) {
    await track("error", { contact_id: contact.id, meta: { where: "send_text", message: String(e) } });
    throw e;
  }
}

export async function sendButtons(contact: Contact, text: string, buttons: ig.Button[], recipient?: ig.Recipient) {
  const r = await ig.sendButtons(recipient || { id: contact.igsid }, text, buttons);
  await logMessage(contact.id, "out", text, { buttons }, r.message_id);
}

/** Tracked link for the button of the current step (see /r/[id]). */
export const stepLink = (run: Run, key = "a") => `${appUrl()}/r/${run.id}?s=${run.step_index}${key === "a" ? "" : `&b=${key}`}`;

/**
 * The buttons of a message, ready to send. With one button that goes on, its tap is just "OPEN" or "NEXT"; with more of them it
 * says which one (PICK.<path>), so an old button can never choose something in a later message.
 */
export function stepButtons(run: Run, automation: Automation, only: "OPEN" | "NEXT"): ig.Button[] {
  const step = automation.steps[run.step_index];
  return choices(step).flatMap((c): ig.Button[] => {
    if (c.action === "link") return c.link_url || automation.resource_url ? [{ type: "web_url", title: c.label || "Open", url: stepLink(run, c.key) }] : [];
    return [{ type: "postback", title: c.label || "Next", payload: pb(run.id, splits(step) ? `PICK.${pathOf(step, c.key)}` : only) }];
  });
}

/**
 * Any message, with or without buttons. As the first DM after a comment it goes out as the answer to that comment (recipient): the
 * only one Instagram allows until they answer. If Instagram refuses the buttons there, they are written in the text instead.
 */
export async function sendStep(contact: Contact, step: Step, text: string, buttons: ig.Button[], first?: { recipient: ig.Recipient; about: Parameters<typeof track>[1] }) {
  if (!buttons.length) await sendText(contact, first ? fitBytes(text, PLAIN_TEXT_MAX) : text, first?.recipient);
  else {
    try {
      await sendButtons(contact, text, buttons, first?.recipient);
    } catch (e) {
      if (!first || ig.isUnreachable(e)) throw e;
      const links = buttons.flatMap((b) => (b.type === "web_url" ? [`${b.title}: ${b.url}`] : []));
      const tail = `\n\n${[...links, ...(buttons.some((b) => b.type === "postback") ? [askInText(step)] : [])].join("\n")}`;
      await sendText(contact, fitBytes(text, PLAIN_TEXT_MAX - Buffer.byteLength(tail)) + tail, first.recipient);
      await track("error", { ...first.about, meta: { where: "first_dm_template", message: String(e), recovered: true } });
    }
  }
  if (first) await track("dm_sent", first.about);
}

/** Instead of the buttons, when Instagram refuses them: what they can write back. */
export function askInText(step: Step) {
  if (step.type === "newsletter_optin") return 'Reply "yes" or "no" 👇';
  const names = choices(step).filter((c) => c.action === "next").map((c, i) => `${i + 1}. ${c.label}`);
  return names.length > 1 ? `Reply with a number:\n${names.join("\n")}` : 'Just reply "yes" here and I\'ll send it 👇';
}

/** Shortens text to a byte limit without breaking an emoji. */
export function fitBytes(text: string, max: number) {
  if (Buffer.byteLength(text) <= max) return text;
  let out = "";
  for (const ch of text) {
    if (Buffer.byteLength(out + ch) > max - 3) break;
    out += ch;
  }
  return `${out.trimEnd()}…`;
}

export async function profileUrl() {
  const u = (await ig.getCreds()).username || (await firstAccountOnly(process.env.IG_USERNAME)) || "";
  return `https://www.instagram.com/${u}`;
}

export async function sendFollowGate({ run, automation, contact }: { run: Run; automation: Automation; contact: Contact }, text: string, recipient?: ig.Recipient) {
  const step = automation.steps[run.step_index];
  if (step?.type !== "follow_gate") return;
  await sendButtons(contact, fill(text, vars(contact, automation)), [
    { type: "web_url", title: step.profile_button_label, url: await profileUrl() },
    { type: "postback", title: step.confirm_button_label, payload: pb(run.id, "FOLLOWED") },
  ], recipient);
}
