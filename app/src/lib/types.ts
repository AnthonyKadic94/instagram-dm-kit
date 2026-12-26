import { z } from "zod";

/**
 * A flow is an ordered list of steps. Steps that need the person to respond
 * (opening DM button, follow check, email, permission to email) pause the run
 * until the reply comes in via the webhook.
 */
const httpUrl = z.string().regex(/^https?:\/\/\S+$/i, "is not a valid link (it should start with https://)");

/** Instagram's limit for the text on a button. */
export const BUTTON_LABEL_MAX = 20;

/** Standard texts of the follow check. */
export const FOLLOW_TEXTS = {
  text: "Quick favor! Tap below to follow, then hit the second button for the link.",
  profile_button_label: "Follow my page",
  confirm_button_label: "Send me the link ✅",
  still_not_following_text: "I can't see your follow yet. Follow first and tap again 🙏",
};

/** Instagram shows at most this many buttons under a message. */
export const BUTTONS_MAX = 3;

/**
 * Where a step is in the conversation. The steps stay one flat list; `in` says that a step belongs to the path of one button:
 * "<id of the message>.<key of the button>". Without it, everyone gets the step. See "paths" below.
 */
const place = {
  id: z.string().regex(/^[a-z0-9]{1,20}$/).optional(),
  in: z.string().regex(/^[a-z0-9]{1,20}\.[a-z]{1,3}$/).optional(),
};
/** The second and third button. The first one is in the step's own fields, as it always was. */
const moreButtons = z
  .array(z.object({ key: z.enum(["b", "c"]), label: z.string().max(BUTTON_LABEL_MAX), action: z.enum(["next", "link"]), link_url: httpUrl.optional() }))
  .max(BUTTONS_MAX - 1)
  .optional();
export type MoreButton = NonNullable<z.infer<typeof moreButtons>>[number];

export const stepSchema = z.discriminatedUnion("type", [
  z.object({
    ...place,
    type: z.literal("opening_dm"),
    text: z.string().min(1),
    button_label: z.string().max(BUTTON_LABEL_MAX).default("Send it to me"),
    // none = text only; next = the tap sends the next step; link = the button opens a website right away
    button_action: z.enum(["none", "next", "link"]).default("next"),
    link_url: httpUrl.optional(), // empty = the automation's resource_url
    more_buttons: moreButtons,
  }),
  z.object({
    ...place,
    type: z.literal("follow_gate"),
    text: z.string().min(1),
    profile_button_label: z.string().max(BUTTON_LABEL_MAX).default(FOLLOW_TEXTS.profile_button_label),
    confirm_button_label: z.string().max(BUTTON_LABEL_MAX).default(FOLLOW_TEXTS.confirm_button_label),
    still_not_following_text: z.string().default(FOLLOW_TEXTS.still_not_following_text),
  }),
  z.object({
    ...place,
    type: z.literal("ask_email"),
    text: z.string().min(1),
    invalid_text: z.string().default("That doesn't look like a valid email. Could you check it and send it again?"),
    confirm_text: z.string().default("Got it, thanks! 🙌"),
    allow_skip: z.boolean().default(false),
    skip_label: z.string().max(BUTTON_LABEL_MAX).default("Skip"),
  }),
  z.object({
    ...place,
    type: z.literal("deliver"),
    text: z.string().min(1),
    button_label: z.string().max(BUTTON_LABEL_MAX).default("Open it"),
    send_email: z.boolean().default(true),
  }),
  z.object({
    ...place,
    type: z.literal("newsletter_optin"),
    text: z.string().min(1),
    yes_label: z.string().max(BUTTON_LABEL_MAX).default("Yes please"),
    no_label: z.string().max(BUTTON_LABEL_MAX).default("No thanks"),
    yes_reply: z.string().default("Amazing! Check your inbox to confirm your subscription 📬"),
    no_reply: z.string().default("No worries! Enjoy the resource 🙌"),
    split: z.boolean().optional(), // yes and no each have a path of their own
  }),
  z.object({
    ...place,
    type: z.literal("message"),
    text: z.string().min(1),
    // none = text only; missing = link when link_label + link_url are set (older automations)
    button_action: z.enum(["none", "next", "link"]).optional(),
    link_label: z.string().max(BUTTON_LABEL_MAX).optional(), // the button text, for both "next" and "link"
    link_url: httpUrl.optional(), // empty = the automation's resource_url
    more_buttons: moreButtons,
  }),
  z.object({
    ...place,
    type: z.literal("tag"),
    tag: z.string().min(1),
  }),
  z.object({
    ...place,
    type: z.literal("delay"),
    seconds: z.number().int().min(1).max(60 * 60 * 23),
  }),
]);

/** How much text fits, given whether the message has a button. Plain messages are counted in bytes. */
export const textLimit = (withButton: boolean) => (withButton ? BUTTON_TEXT_MAX : PLAIN_TEXT_MAX);
export const textSize = (t: string, withButton: boolean) => (withButton ? t.length : new TextEncoder().encode(t).length);

export type Step = z.infer<typeof stepSchema>;
export type StepType = Step["type"];

export const automationSchema = z.object({
  name: z.string().min(1),
  active: z.boolean().default(false),
  trigger_type: z.enum(["comment", "dm_keyword", "story_reply", "ref_link"]).default("comment"),
  keywords: z.array(z.string()).default([]),
  match_mode: z.enum(["contains", "exact", "any"]).default("contains"),
  // one post id, or several separated by commas (see mediaIds); null = any post; NO_REEL = none chosen yet. The other media_* fields describe the first one.
  media_id: z.string().nullable().optional(),
  media_permalink: z.string().nullable().optional(),
  media_caption: z.string().nullable().optional(),
  media_thumbnail: z.string().nullable().optional(),
  public_reply_enabled: z.boolean().default(true),
  public_replies: z.array(z.string()).default([]),
  steps: z.array(stepSchema).default([]),
  resource_title: z.string().nullable().optional(),
  resource_url: z.string().nullable().optional(),
  email_subject: z.string().nullable().optional(),
  email_body: z.string().nullable().optional(),
  cooldown_hours: z.number().int().min(0).default(24),
});
/** Some fields of an automation, exactly as given: .partial() alone would fill in the rest (no messages, off) and so erase them. */
export const automationPatch = z.object({
  ...automationSchema.omit({ cooldown_hours: true }).partial().shape,
  active: z.boolean().optional(),
  trigger_type: automationSchema.shape.trigger_type.unwrap().optional(),
  keywords: z.array(z.string()).optional(),
  match_mode: automationSchema.shape.match_mode.unwrap().optional(),
  public_reply_enabled: z.boolean().optional(),
  public_replies: z.array(z.string()).optional(),
  steps: z.array(stepSchema).optional(),
});
export type AutomationInput = z.infer<typeof automationSchema>;

export type Automation = AutomationInput & {
  id: string;
  created_at: string;
  updated_at: string;
};

export type Contact = {
  id: string;
  igsid: string;
  username: string | null;
  name: string | null;
  is_follower: boolean | null;
  email: string | null;
  newsletter_status: "none" | "pending" | "subscribed" | "unsubscribed";
  unsubscribe_token: string;
  tags: string[];
  last_inbound_at: string | null;
  created_at: string;
};

export type Run = {
  id: string;
  automation_id: string;
  contact_id: string;
  status: "active" | "waiting" | "completed" | "failed" | "expired" | "cancelled";
  step_index: number;
  waiting_for: string | null;
  resume_at: string | null;
  comment_id: string | null;
  media_id: string | null;
  attempts: number;
  data: Record<string, unknown>;
};

/** Kept in media_id while no post is chosen. It is no post's id, so a draft can never answer a comment, not even by accident. */
export const NO_REEL = "none";
/** The posts an automation runs on. Empty = any post or reel, or none yet (needsReel). */
export const mediaIds = (a: { media_id?: string | null }) => (a.media_id || "").split(",").map((id) => id.trim()).filter((id) => id && id !== NO_REEL);
/** A draft: it can be saved, but not turned on. */
export const needsReel = (a: { trigger_type: string; media_id?: string | null }) => a.trigger_type === "comment" && !!a.media_id && !mediaIds(a).length;
export const REEL_FIRST = "Select one reel first";

/** Instagram's limit for the text above a button. Longer text would be cut off. */
export const BUTTON_TEXT_MAX = 640;
/** Instagram's limit for a plain message (bytes, so emoji count for more). */
export const PLAIN_TEXT_MAX = 1000;

/** What a step's button does: open a link, send the next step, or no button at all. */
export function buttonAction(s: Step): "none" | "next" | "link" {
  if (s.type === "opening_dm") return s.button_action ?? "next";
  if (s.type === "message") return s.button_action ?? (s.link_url && s.link_label ? "link" : "none");
  if (s.type === "deliver") return "link";
  return "none";
}

/* ---- paths: what a tap on each button leads to ---- */

export type Choice = { key: string; label: string; action: "next" | "link"; link_url?: string };

/** The buttons of a message, from top to bottom. Not those of the follow check and "Send the link": there is nothing to choose there. */
export function choices(s: Step): Choice[] {
  if (s.type === "newsletter_optin") return [{ key: "yes", label: s.yes_label, action: "next" }, { key: "no", label: s.no_label, action: "next" }];
  if (s.type !== "opening_dm" && s.type !== "message") return [];
  const action = buttonAction(s);
  if (action === "none") return [];
  return [{ key: "a", label: (s.type === "message" ? s.link_label : s.button_label) || "", action, link_url: s.link_url }, ...(s.more_buttons ?? [])];
}
const nextChoices = (s: Step) => choices(s).filter((c) => c.action === "next");

/** The conversation splits here: two or more buttons go on in their own way. */
export const splits = (s: Step) => (s.type === "newsletter_optin" ? !!s.split : nextChoices(s).length > 1);
/** The buttons with a path of their own. */
export const pathChoices = (s: Step) => (splits(s) ? nextChoices(s) : []);
export const pathOf = (s: Step, key: string) => `${s.id}.${key}`;
/** The place of the message whose button starts this path, or -1. */
export const parentOf = (steps: Step[], path?: string) => (path ? steps.findIndex((s) => !!s.id && s.id === path.split(".")[0]) : -1);

/** The step after this one on the same path. At the end of a path it goes on after the split, where everyone comes together. steps.length = the end. */
export function nextStep(steps: Step[], i: number): number {
  const path = steps[i]?.in;
  const next = steps.findIndex((s, j) => j > i && s.in === path);
  if (next >= 0) return next;
  const parent = parentOf(steps, path);
  return parent >= 0 && parent < i ? nextStep(steps, parent) : steps.length;
}

/** Where a tap on this button goes. A path without messages goes on after the split. */
export function afterChoice(steps: Step[], i: number, key: string): number {
  const s = steps[i];
  const first = s?.id && splits(s) ? steps.findIndex((x, j) => j > i && x.in === pathOf(s, key)) : -1;
  return first >= 0 ? first : nextStep(steps, i);
}

/** Every step that can still come after this one; with a key only after that button. */
export function stepsAfter(steps: Step[], i: number, key?: string): Step[] {
  const seen = new Set<number>();
  const go = (j: number) => {
    if (j >= steps.length || seen.has(j)) return;
    seen.add(j);
    const paths = pathChoices(steps[j]);
    if (paths.length) for (const c of paths) go(afterChoice(steps, j, c.key));
    else go(nextStep(steps, j));
  };
  const here = steps[i] ? pathChoices(steps[i]) : [];
  if (key !== undefined) go(afterChoice(steps, i, key));
  else if (here.length) for (const c of here) go(afterChoice(steps, i, c.key));
  else go(nextStep(steps, i));
  return [...seen].sort((x, y) => x - y).map((j) => steps[j]);
}

/** Does this step open a link with one of its buttons? */
export const hasLink = (s: Step) => s.type === "deliver" || choices(s).some((c) => c.action === "link");
/** All links people can open in this automation. */
export const allLinks = (a: { steps: Step[]; resource_url?: string | null }) =>
  [...new Set(a.steps.flatMap((s) => (s.type === "deliver" ? [a.resource_url] : choices(s).filter((c) => c.action === "link").map((c) => c.link_url || a.resource_url))).filter((l): l is string => !!l))];

/** Which "next" button of the automation this is: 1 for the first message with one, and so on. 0 = the opening DM's. Goes with next_tapped events. */
export const nextNumber = (steps: Step[], index: number) => (steps[index]?.type === "opening_dm" ? 0 : steps.slice(0, index + 1).filter((s) => s.type === "message" && nextChoices(s).length > 0).length);

/** The conversation waits here for a tap on one of the message's buttons. */
export const waitsForTap = (steps: Step[], i: number) => steps[i].type !== "newsletter_optin" && nextChoices(steps[i]).length > 0 && (steps[i].type === "opening_dm" || stepsAfter(steps, i).length > 0);

/** Where a link button goes: its own link, or the automation's link. */
export function buttonLink(s: Step, a: { resource_url?: string | null }): string | null {
  const own = s.type === "opening_dm" || s.type === "message" ? s.link_url : null;
  return own || a.resource_url || null;
}

/**
 * A comment allows exactly one DM until the person taps a "next" button or replies. Opening a link is not
 * a reply for Instagram, so after such a button the next step waits until they write something back.
 */
export function opensWithLink(a: { trigger_type: string; steps: Step[] }) {
  return a.trigger_type === "comment" && a.steps[0]?.type === "opening_dm" && buttonAction(a.steps[0]) === "link" && !waitsForTap(a.steps, 0);
}

/** Instagram allows one DM after a comment, so that one has to be the first message. Only a follow check may come before it. */
export function startsRight(a: { trigger_type: string; steps: Step[] }) {
  return a.trigger_type !== "comment" || a.steps[a.steps[0]?.type === "follow_gate" ? 1 : 0]?.type === "opening_dm";
}

/** This step is on the path of people who said no to emails. */
function afterNo(steps: Step[], i: number): boolean {
  const path = steps[i].in, parent = parentOf(steps, path);
  return parent >= 0 && ((steps[parent].type === "newsletter_optin" && !!path?.endsWith(".no")) || afterNo(steps, parent));
}

/** Everything that would go wrong once live, in plain words. step = index in steps, or null. */
export function flowProblems(a: { trigger_type: string; steps: Step[]; resource_url?: string | null; media_id?: string | null }): { step: number | null; message: string }[] {
  const out: { step: number | null; message: string }[] = [];
  if (needsReel(a)) out.push({ step: null, message: `${REEL_FIRST}.` });
  if (!a.steps.length) out.push({ step: null, message: "Add at least one message." });
  a.steps.forEach((s, step) => {
    const parent = a.steps[parentOf(a.steps, s.in)];
    if (s.in && (!parent || a.steps.indexOf(parent) >= step || !pathChoices(parent).some((c) => pathOf(parent, c.key) === s.in))) out.push({ step, message: "This message belongs to a button that isn't there." });
    if (s.id && a.steps.findIndex((x) => x.id === s.id) < step) out.push({ step, message: "Two messages have the same id." });
    const add = (message: string) => out.push({ step, message });
    const action = buttonAction(s);
    const texts = s.type === "follow_gate" ? [s.text, s.still_not_following_text] : "text" in s ? [s.text] : [];
    const hasButton = action !== "none" || s.type === "follow_gate" || s.type === "newsletter_optin";
    for (const t of texts) {
      if (!t.trim()) add("Write the message text.");
      else if (textSize(t, hasButton) > textLimit(hasButton)) {
        const over = textSize(t, hasButton) - textLimit(hasButton);
        add(`The text is ${over} character${over === 1 ? "" : "s"} too long. Instagram allows ${textLimit(hasButton)} ${hasButton ? "with a button. Shorten it, or send it without a button" : "in one message"}.`);
      }
    }
    const buttons = s.type === "newsletter_optin" ? [] : choices(s);
    if (s.type === "deliver" ? !s.button_label.trim() : buttons.length === 1 && !buttons[0].label.trim()) add("Give the button a name.");
    if ((s.type === "newsletter_optin" ? [s.yes_label, s.no_label] : buttons.length > 1 ? buttons.map((b) => b.label) : ["-"]).some((l) => !l.trim())) add("Give every button a name.");
    if (new Set(buttons.map((b) => b.label.trim().toLowerCase())).size < buttons.length) add("Give every button a different name.");
    if (s.type === "deliver" ? !buttonLink(s, a) : buttons.some((b) => b.action === "link" && !(b.link_url || a.resource_url))) add("Add the link this button should open.");
    const empty = buttons.find((b) => b.action === "next" && afterChoice(a.steps, step, b.key) >= a.steps.length);
    if (empty) add(buttons.length > 1 ? `“${empty.label}” sends the next message, but there is none. Add one below it, or let the button open a link.` : "The button sends the next message, but there is none. Add one below, or let the button open a link.");
    if (s.type === "ask_email" && afterNo(a.steps, step)) add("They just said no to your emails, so this question is never asked. Remove it.");
  });
  return out;
}

/** Shortest flow: one DM whose button opens the link. */
export function directSteps(): Step[] {
  return [{ type: "opening_dm", text: "Hey {first_name}! 👋 Thanks for your comment. Here it is, tap the button to open it 👇", button_label: "Open it", button_action: "link" }];
}

/** The texts for "Ask for their email first": say yes to the emails, then leave the address. "Maybe later" gets the link right away. */
export const EMAIL_TEXTS = {
  opening: { text: "Hey {first_name}! 👋 Thanks for the comment.\n\nSaw you're after {resource_title} 👀", button_label: "Send it over" },
  permission: {
    type: "newsletter_optin",
    text: "Oh, and while I've got you...\n\nOnce a month I send out an email with the AI skills and tools worth stealing for your business. You can unsubscribe at any time.\n\nWant me to add you?",
    yes_label: "✅ Yes, I'm in",
    no_label: "⏭️ Maybe later",
    yes_reply: "You're in! 🙌",
    no_reply: "No worries! 🙌",
  },
  ask: {
    type: "ask_email",
    text: "Drop your best email below 👇\n\n(WARNING: YOU'LL RECEIVE VALUABLE EMAILS)",
    invalid_text: "That doesn't look like a valid email. Could you check it and send it again?",
    confirm_text: "Got it, thanks! 🙌",
    allow_skip: false,
    skip_label: "Skip",
  },
} satisfies { opening: object; permission: Step; ask: Step };

/** They leave their email in this flow, but are never asked if you may email them. Returns the place of the email step, or -1. */
export function missingPermission(steps: Step[]) {
  return steps.some((s) => s.type === "newsletter_optin") ? -1 : steps.findIndex((s) => s.type === "ask_email");
}

/** The default "comment → follow → permission → email → deliver" flow. */
export function defaultSteps(): Step[] {
  return [
    { type: "opening_dm", ...EMAIL_TEXTS.opening, button_action: "next" },
    { type: "follow_gate", ...FOLLOW_TEXTS },
    { ...EMAIL_TEXTS.permission },
    { ...EMAIL_TEXTS.ask },
    { type: "deliver", text: "Here you go 👇", button_label: "Open it", send_email: true },
  ];
}
