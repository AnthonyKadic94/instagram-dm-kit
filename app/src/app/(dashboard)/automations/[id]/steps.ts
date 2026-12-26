import { buttonAction, choices, EMAIL_TEXTS, firstDm, FOLLOW_TEXTS, hasLink, stepsAfter, textLimit, textSize, type Step, type StepType } from "@/lib/types";

/* What the editor knows about each kind of step. */

export const STEP_INFO: Record<StepType, { label: string; icon: string; help: string }> = {
  opening_dm: { label: "First message", icon: "👋", help: "The DM they get right after the trigger. Instagram allows one message until the person taps a button that sends the next one, or replies." },
  message: { label: "Message", icon: "💬", help: "A message with or without a button." },
  deliver: { label: "Send the link", icon: "🎁", help: "A message whose button opens your link." },
  follow_gate: { label: "Follow check", icon: "👀", help: "Checks if they follow you. If not, they get a button to your profile and a button to check again. They only get the next message once they follow you." },
  ask_email: { label: "Ask for email", icon: "📧", help: "Waits for them to type their email and asks again if it's not valid. Skipped if you already have it." },
  newsletter_optin: { label: "Ask permission to email", icon: "📬", help: "Asks if you may email them. Yes: they leave their email, and you can download it in Contacts. No: they get the link without leaving their email." },
  tag: { label: "Add tag", icon: "🏷️", help: "Tags the contact. They don't see this." },
  delay: { label: "Wait", icon: "⏱️", help: "Pause before the next message." },
};
export const EMAIL_STEPS: StepType[] = ["ask_email", "newsletter_optin"];
export type Delivery = "direct" | "email";

/** "email" = they leave their email before they get the link. Asking for it after the link is still "direct". */
export function deliveryOf(steps: Step[]): Delivery {
  const email = steps.findIndex((s) => EMAIL_STEPS.includes(s.type));
  const link = steps.findIndex(hasLink);
  return email < 0 || (link >= 0 && link < email && !steps.some((s) => s.type === "deliver" && s.send_email)) ? "direct" : "email";
}

export function newStep(type: StepType): Step {
  switch (type) {
    case "opening_dm": return { type, text: "Hey {first_name}! Tap below and I'll send it 👇", button_label: "Send it to me", button_action: "next" };
    case "follow_gate": return { type, ...FOLLOW_TEXTS };
    case "ask_email": return { ...EMAIL_TEXTS.ask };
    case "deliver": return { type, text: "Here you go 👇", button_label: "Open it", send_email: true };
    case "newsletter_optin": return { ...EMAIL_TEXTS.permission };
    case "message": return { type, text: "", button_action: "none" };
    case "tag": return { type, tag: "lead" };
    case "delay": return { type, seconds: 3 };
  }
}

/** The link goes out before the follow check, so everyone gets it. Gives the place of that check, or -1. */
export function lateFollowCheck(steps: Step[]) {
  return steps.findIndex((s, i) => s.type === "follow_gate" && steps.some((x, j) => j < i && hasLink(x) && stepsAfter(steps, j).includes(s)));
}

/** Puts the follow check on top. The other steps stay as they are; the owner can still move it. */
export function withFollowCheck(all: Step[]): Step[] {
  const check = all.find((s) => s.type === "follow_gate") ?? newStep("follow_gate");
  const { in: _path, ...top } = check; // out of the path of a button, if it was on one
  void _path;
  return [top as Step, ...all.filter((s) => s !== check)];
}

/** What moves the conversation from this step to the next one. */
export function between(steps: Step[], i: number, trigger: string) {
  const s = steps[i], first = firstDm({ trigger_type: trigger, steps }, i);
  if (buttonTooLong(s)) return "Waiting for a shorter text, or no button";
  if (first && ["opening_dm", "message", "deliver"].includes(s.type) && !choices(s).some((c) => c.action === "next")) return first === "maybe" ? "Sent right after, or when they reply" : "When they reply"; // someone who already followed hasn't answered yet
  if (s.type === "follow_gate") return "Once they follow you";
  if (s.type === "ask_email") return "After they send their email";
  if (s.type === "newsletter_optin") return "After they answer";
  if (s.type === "delay") return `After ${s.seconds} second${s.seconds === 1 ? "" : "s"}`;
  const next = s.type === "opening_dm" || s.type === "message" ? choices(s).find((c) => c.action === "next") : undefined;
  if (next) return `When they tap “${next.label || "the button"}”`;
  return "Sent right after";
}

/** The step has an optional button, but its text is over Instagram's limit for one. */
export function buttonTooLong(s: Step) {
  return (s.type === "opening_dm" || s.type === "message") && buttonAction(s) !== "none" && textSize(s.text, true) > textLimit(true);
}
