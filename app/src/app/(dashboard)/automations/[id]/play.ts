import { extractEmail, MAX_TRIES, saysNo, saysSkip, saysYes } from "@/lib/replies";
import { fill as fillIn, personVars } from "@/lib/variables";
import { buttonAction, buttonLink, type Automation } from "@/lib/types";

/**
 * Plays an automation in the phone preview, with what the example person does. It has to do the same as the real engine
 * (engine.ts and engine-run.ts): tests/flow.test.mts plays the same conversations with both and compares the messages.
 */
export const PERSON = { name: "John Doe", username: "john.doe", email: "john@example.com" };

/** go = the main button, no = the second answer or "skip", follow = the profile button. */
export type Answer = { do: "go" | "no" | "follow" } | { do: "link"; step: number } | { do: "text"; text: string };
export type Button = { label: string; answer: Answer };
// mine = sent by the automation, theirs = what the example person writes. step = the message it belongs to.
export type Item = { kind: "mine"; text: string; step?: number; buttons?: Button[]; chips?: Button[] } | { kind: "theirs"; text: string } | { kind: "note"; text: string };
type Waiting = "open" | "next" | "follow" | "email" | "newsletter";
export type Played = { items: Item[]; /** What it waits for, and at which step. */ waiting: { step: number; for: Waiting } | null };

export function play(a: Automation, follower: boolean, answers: Answer[], where: (url: string | null) => string, keyword = ""): Played {
  const items: Item[] = [];
  const comment = a.trigger_type === "comment";
  let opened = !comment, named = opened, follows = follower, email = "", noEmail = false, tries = 0, at = 0;
  let waiting: Waiting | null = null;

  const note = (text: string) => { items.push({ kind: "note", text }); };
  const theirs = (text: string) => { items.push({ kind: "theirs", text }); };
  const say = (text: string, buttons?: Button[], chips?: Button[]) => {
    // After a comment Instagram only gives the username; the name comes once they answer.
    const who = opened || named ? PERSON : { username: PERSON.username };
    items.push({ kind: "mine", step: at, text: fillIn(text, { ...personVars(who), email, resource_title: a.resource_title || "the resource", resource_url: a.resource_url || "" }), buttons, chips });
  };
  const link = (label: string): Button => ({ label, answer: { do: "link", step: at } });
  const go = (label: string): Button => ({ label, answer: { do: "go" } });
  const later = (i: number) => a.steps.slice(i + 1).some((s) => s.type === "ask_email");
  const gate = (text: string) => {
    const s = a.steps[at];
    if (s.type === "follow_gate") say(text, [{ label: s.profile_button_label, answer: { do: "follow" } }, go(s.confirm_button_label)]);
  };
  const next = () => { at++; tries = 0; waiting = null; };

  /** Sends messages until it has to wait for an answer. */
  const run = () => {
    for (; at < a.steps.length; next()) {
      const s = a.steps[at], last = at === a.steps.length - 1;
      if (s.type === "opening_dm") {
        const action = buttonAction(s);
        if (action === "next" && !comment) continue; // they wrote first, so "tap to continue" isn't needed
        say(s.text, action === "none" ? undefined : [action === "link" ? link(s.button_label) : go(s.button_label)]);
        if (action === "next" || (!opened && !last)) return void (waiting = "open");
      } else if (s.type === "message") {
        const action = buttonAction(s), waits = action === "next" && !last;
        say(s.text, waits ? [go(s.link_label || "Next")] : action === "link" ? [link(s.link_label || "Open")] : undefined);
        if (waits) return void (waiting = "next");
      } else if (s.type === "follow_gate") {
        if (follows) { named = true; note("Follow check skipped: they already follow you"); continue; }
        gate(s.text);
        return void (waiting = "follow");
      } else if (s.type === "ask_email") {
        if (email || noEmail) continue;
        say(s.text, undefined, s.allow_skip ? [{ label: s.skip_label, answer: { do: "no" } }] : undefined);
        return void (waiting = "email");
      } else if (s.type === "newsletter_optin") {
        if (!email && !later(at)) continue;
        say(s.text, [go(s.yes_label), { label: s.no_label, answer: { do: "no" } }]);
        return void (waiting = "newsletter");
      } else if (s.type === "deliver") {
        say(s.text, a.resource_url ? [link(s.button_label)] : undefined);
        if (s.send_email && email && !noEmail) note(`Also sent by email to ${email}`);
      } else if (s.type === "delay") {
        note(s.seconds < 60 ? `${s.seconds} second${s.seconds === 1 ? "" : "s"} later` : `${+(s.seconds / 60).toFixed(1)} min later`);
      }
    }
    note("End of the conversation");
  };

  const act = (answer: "go" | "no") => {
    const s = a.steps[at];
    if (waiting === "open") opened = true;
    else if (waiting === "follow" && s.type === "follow_gate") {
      opened = true;
      if (!follows) { tries++; gate(s.still_not_following_text); return; }
    } else if (waiting === "newsletter" && s.type === "newsletter_optin") {
      const asks = later(at);
      if (answer === "no") {
        if (asks) noEmail = true;
        if (s.no_reply) say(s.no_reply);
      } else if (s.yes_reply && (email || !asks)) say(s.yes_reply);
    }
    next();
    run();
  };

  const typed = (text: string) => {
    const s = a.steps[at];
    if (waiting === "open" || waiting === "next") return act("go");
    if (waiting === "follow" && (follows || tries < MAX_TRIES)) return act("go");
    if (waiting === "newsletter" && (saysYes(text) || saysNo(text))) return act(saysYes(text) ? "go" : "no");
    if (waiting === "email" && s.type === "ask_email") {
      const found = extractEmail(text);
      if (found) {
        email = found;
        if (s.confirm_text) say(s.confirm_text);
      } else if (!(s.allow_skip && saysSkip(text)) && tries < MAX_TRIES) {
        tries++;
        return say(s.invalid_text);
      }
      next();
      return run();
    }
    note("No automatic reply. You see this message in your inbox.");
  };

  if (comment) note(`John comments${keyword ? ` “${keyword}”` : ""} on your reel`);
  else if (a.trigger_type === "ref_link") note("John opens your link");
  else theirs(keyword || "Hi!");
  run();
  for (const x of answers) {
    if (x.do === "text") { theirs(x.text); typed(x.text); }
    else if (x.do === "follow") { if (!follows) { follows = true; note("John opens your profile and follows you"); } }
    else if (x.do === "link") note(`John opens ${where(buttonLink(a.steps[x.step], a))}`);
    else if (waiting) {
      const label = labelOf(a.steps[at], x.do);
      note(`John taps “${label}”`);
      act(x.do);
    }
  }
  return { items, waiting: waiting ? { step: at, for: waiting } : null };
}

const labelOf = (s: Automation["steps"][number], what: "go" | "no") =>
  s.type === "opening_dm" ? s.button_label : s.type === "message" ? s.link_label || "Next" : s.type === "follow_gate" ? s.confirm_button_label : s.type === "newsletter_optin" ? (what === "go" ? s.yes_label : s.no_label) : s.type === "ask_email" ? s.skip_label : "";

/** What someone does who says yes to everything, until the conversation waits at this step. For a tap in the whole conversation. */
export function answersUntil(a: Automation, follower: boolean, step: number): Answer[] {
  const answers: Answer[] = [];
  for (let n = 0; n < 60; n++) {
    const { waiting } = play(a, follower, answers, () => "");
    if (!waiting || waiting.step >= step) break;
    if (waiting.for === "follow") answers.push({ do: "follow" }, { do: "go" });
    else answers.push(waiting.for === "email" ? { do: "text", text: PERSON.email } : { do: "go" });
  }
  return answers;
}
