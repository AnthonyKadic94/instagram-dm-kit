import "server-only";
import * as ig from "./instagram";
import { appUrl } from "./email";
import { fill } from "./variables";
import { logMessage, pb, settings, track, vars } from "./engine-data";
import type { Automation, Contact, Run } from "./types";

/* Sending DMs. Everything sent is also saved for the inbox. */

export async function sendText(contact: Contact, text: string) {
  try {
    const r = await ig.sendText({ id: contact.igsid }, text);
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
export const stepLink = (run: Run) => `${appUrl()}/r/${run.id}?s=${run.step_index}`;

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
  const s = await settings();
  const u = s?.ig_username || process.env.IG_USERNAME || "";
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
