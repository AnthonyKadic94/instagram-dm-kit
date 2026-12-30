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
    split: z.boolean().optional(), // who already followed ("old") and who just did ("new") each have a path of their own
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

/** What can start an automation. A comment comes first: it has the strictest rules, so an automation that also starts with one follows those. */
export const TRIGGERS = ["comment", "dm_keyword", "story_reply", "ref_link"] as const;
export type Trigger = (typeof TRIGGERS)[number];

export const automationSchema = z.object({
  name: z.string().min(1),
  active: z.boolean().default(false),
  trigger_type: z.enum(TRIGGERS).default("comment"),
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
  /** The other ways it can start (triggers.ts). Missing = not loaded here. */
  also?: Trigger[];
  /** Story replies: only on these stories. Empty = any story. */
  stories?: string[];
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

/** Everything that starts it. */
export const triggersOf = (a: { trigger_type: Trigger; also?: Trigger[] }): Trigger[] => [a.trigger_type, ...(a.also ?? [])];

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
export const splits = (s: Step) => (s.type === "newsletter_optin" || s.type === "follow_gate" ? !!s.split : nextChoices(s).length > 1);
/** No buttons, but the outcomes of the follow check. */
const FOLLOW_PATHS: Choice[] = [{ key: "old", label: "Already follows you", action: "next" }, { key: "new", label: "Just followed you", action: "next" }];
/** The buttons (or outcomes) with a path of their own. */
export const pathChoices = (s: Step) => (!splits(s) ? [] : s.type === "follow_gate" ? FOLLOW_PATHS : nextChoices(s));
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
export function afterChoice(steps: Step[], i: number, key?: string): number {
  const s = steps[i];
  const first = key && s?.id && splits(s) ? steps.findIndex((x, j) => j > i && x.in === pathOf(s, key)) : -1;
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

/** They said yes to emails, and at the email question (step i) they don't want to after all: on with the path of "no", or else with what comes after the question. */
export const insteadOfEmail = (steps: Step[], question: number, i: number) =>
  splits(steps[question]) && !stepsAfter(steps, question, "no").includes(steps[i]) ? afterChoice(steps, question, "no") : nextStep(steps, i);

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
  return a.trigger_type === "comment" && !!a.steps[0] && buttonAction(a.steps[0]) === "link" && !waitsForTap(a.steps, 0);
}

/**
 * After a comment Instagram allows one DM until they answer. Is this step that DM? "maybe" = only for people who skipped a follow
 * check because they already followed.
 */
export function firstDm(a: { trigger_type: string; steps: Step[] }, i: number): "yes" | "maybe" | null {
  if (a.trigger_type !== "comment") return null;
  let checked = false;
  for (let j = 0; j < a.steps.length; j = afterChoice(a.steps, j, "old")) {
    if (j === i) return checked ? "maybe" : "yes";
    if (a.steps[j].type === "follow_gate") checked = true;
    else if (a.steps[j].type !== "tag" && a.steps[j].type !== "delay") return null;
  }
  return null;
}

/** This step is on the path of people who said no to emails. */
function afterNo(steps: Step[], i: number): boolean {
  const path = steps[i].in, parent = parentOf(steps, path);
  return parent >= 0 && ((steps[parent].type === "newsletter_optin" && !!path?.endsWith(".no")) || afterNo(steps, parent));
}

/** "drive.google.com/x" → "https://drive.google.com/x" */
export function withHttps(url: unknown) {
  const u = typeof url === "string" ? url.trim() : "";
  return !u || /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
}
/** A step as it is saved: links complete, empty fields left out. */
export function cleanStep(step: Step): Step {
  const s = { ...step } as Record<string, unknown> & { more_buttons?: MoreButton[] };
  const link = (o: Record<string, unknown>) => { const { link_url, ...rest } = o; const url = withHttps(link_url); return url ? { ...rest, link_url: url } : rest; };
  if (s.more_buttons) s.more_buttons = s.more_buttons.map((b) => link(b) as MoreButton);
  if (!s.link_label) delete s.link_label;
  return link(s) as unknown as Step;
}
const FIELD_PROBLEMS: Record<string, string> = { text: "Write the message text.", button_label: "Give the button a name (max 20 characters).", link_label: "The button name can be max 20 characters.", link_url: "The link is not valid.", more_buttons: "Check the names (max 20 characters) and links of the buttons.", tag: "Fill in the tag.", seconds: "Choose a waiting time of 1 second to 23 hours." };

/**
 * For a draft: everything can be saved, also a message without a text or with half a link. Only what the app itself needs to show
 * it again (the kind of message, the ids) has to be right. Null when it isn't.
 */
export function draftStep(input: unknown): Step | null {
  const parsed = stepSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const copy = structuredClone(input) as Record<PropertyKey, unknown>;
  const undo: (() => void)[] = [];
  for (const { path } of parsed.error.issues) {
    let at = copy;
    for (const key of path.slice(0, -1)) at = at?.[key] as typeof at;
    const key = path.at(-1);
    if (!at || key === undefined || !["string", "number"].includes(typeof at[key])) return null;
    const own = at[key];
    at[key] = typeof own === "number" ? 1 : "https://a"; // passes as a text, a name and a link, but not as an id
    undo.push(() => {
      let to = filled.data as unknown as Record<PropertyKey, unknown>;
      for (const k of path.slice(0, -1)) to = to[k] as typeof to;
      to[key] = own;
    });
  }
  const filled = stepSchema.safeParse(copy);
  if (!filled.success) return null;
  undo.forEach((f) => f());
  return filled.data;
}

/** Everything that would go wrong once live, in plain words. step = index in steps, or null. */
export function flowProblems(a: { trigger_type: string; match_mode?: string; keywords?: string[]; steps: Step[]; resource_url?: string | null; media_id?: string | null }): { step: number | null; message: string }[] {
  const out: { step: number | null; message: string }[] = [];
  if (needsReel(a)) out.push({ step: null, message: `${REEL_FIRST}.` });
  if (a.keywords && a.match_mode !== "any" && !a.keywords.some((k) => k.trim())) out.push({ step: null, message: "Add a keyword first." });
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
    if (out.some((p) => p.step === step)) return;
    const wrong = stepSchema.safeParse(cleanStep(s)).error?.issues[0];
    if (wrong) add(FIELD_PROBLEMS[String(wrong.path[0])] ?? `${wrong.path.join(".")}: ${wrong.message}`);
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
