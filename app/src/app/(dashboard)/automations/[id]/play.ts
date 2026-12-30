import { extractEmail, matchChoice, MAX_TRIES, saysNo, saysSkip, saysYes } from "@/lib/replies";
import { fill as fillIn, personVars } from "@/lib/variables";
import { afterChoice, buttonLink, choices, insteadOfEmail, nextStep, parentOf, pathChoices, splits, stepsAfter, waitsForTap, type Automation, type Step } from "@/lib/types";

/**
 * Plays an automation in the phone preview, with what the example person does. It has to do the same as the real engine
 * (engine.ts and engine-run.ts): tests/flow.test.mts plays the same conversations with both and compares the messages.
 */
export const PERSON = { name: "John Doe", username: "john.doe", email: "john@example.com" };

/** pick = one of several buttons. go = the main button, no = the second answer or "skip", follow = the profile button. */
export type Answer = { do: "go" | "no" | "follow" } | { do: "pick"; key: string } | { do: "link"; step: number; key?: string } | { do: "text"; text: string };
export type Button = { label: string; answer: Answer };
// mine = sent by the automation, theirs = what the example person writes. step = the message it belongs to.
export type Item = { kind: "mine"; text: string; step?: number; buttons?: Button[]; chips?: Button[] } | { kind: "theirs"; text: string } | { kind: "note"; text: string };
type Waiting = "open" | "next" | "follow" | "email" | "newsletter";
export type Played = { items: Item[]; /** What it waits for, and at which step. */ waiting: { step: number; for: Waiting } | null };

export function play(a: Automation, follower: boolean, answers: Answer[], where: (url: string | null) => string, keyword = ""): Played {
  const items: Item[] = [];
  const comment = a.trigger_type === "comment";
  let opened = !comment, named = opened, follows = follower, email = "", noEmail = false, tries = 0, at = 0, saidYes = -1; // saidYes = the question about emails they said yes to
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
  const later = (i: number, key?: string) => stepsAfter(a.steps, i, key).some((s) => s.type === "ask_email");
  const gate = (text: string) => {
    const s = a.steps[at];
    if (s.type === "follow_gate") say(text, [{ label: s.profile_button_label, answer: { do: "follow" } }, go(s.confirm_button_label)]);
  };
  const next = (key?: string) => { at = key ? afterChoice(a.steps, at, key) : nextStep(a.steps, at); tries = 0; waiting = null; };

  /** After a comment Instagram allows one DM; the rest waits until they write back. */
  const mustReply = () => !opened && stepsAfter(a.steps, at).length > 0;

  /** Sends messages until it has to wait for an answer. */
  const run = () => {
    for (let via: string | undefined; at < a.steps.length; next(via), via = undefined) {
      const s = a.steps[at], taps = waitsForTap(a.steps, at);
      if (s.type === "opening_dm") {
        const list = choices(s);
        if (list.length === 1 && list[0].action === "next" && !comment) continue; // they wrote first, so "tap to continue" isn't needed
        say(s.text, list.length ? buttonsOf(s, at) : undefined);
        if (taps || mustReply()) return void (waiting = "open");
      } else if (s.type === "message") {
        const list = buttonsOf(s, at).filter((b) => taps || b.answer.do === "link");
        say(s.text, list.length ? list : undefined);
        if (taps || mustReply()) return void (waiting = taps ? "next" : "open");
      } else if (s.type === "follow_gate") {
        if (follows) { named = true; note("Follow check skipped: they already follow you"); via = "old"; continue; }
        gate(s.text);
        return void (waiting = "follow");
      } else if (s.type === "ask_email") {
        if (email || noEmail) continue;
        say(s.text, undefined, s.allow_skip && opened ? [{ label: s.skip_label, answer: { do: "no" } }] : undefined);
        return void (waiting = "email");
      } else if (s.type === "newsletter_optin") {
        if (!email && !later(at) && !splits(s)) continue;
        say(s.text, [go(s.yes_label), { label: s.no_label, answer: { do: "no" } }]);
        return void (waiting = "newsletter");
      } else if (s.type === "deliver") {
        say(s.text, a.resource_url ? [link(s.button_label)] : undefined);
        if (s.send_email && email && !noEmail) note(`Also sent by email to ${email}`);
        if (mustReply()) return void (waiting = "open");
      } else if (s.type === "delay") {
        note(s.seconds < 60 ? `${s.seconds} second${s.seconds === 1 ? "" : "s"} later` : `${+(s.seconds / 60).toFixed(1)} min later`);
      }
    }
    note("End of the conversation");
  };

  const act = (answer: "go" | "no", key?: string) => {
    const s = a.steps[at];
    let to = key ?? pathChoices(s)[0]?.key;
    opened = true;
    if (waiting === "follow" && s.type === "follow_gate") {
      if (!follows) { tries++; gate(s.still_not_following_text); return; }
      to = "new";
    } else if (waiting === "newsletter" && s.type === "newsletter_optin") {
      to = answer === "no" ? "no" : "yes";
      const asks = later(at, splits(s) && answer === "go" ? "yes" : undefined);
      if (answer === "no") {
        if (asks) noEmail = true;
        if (s.no_reply) say(s.no_reply);
      } else {
        saidYes = at;
        if (s.yes_reply && (email || !asks)) say(s.yes_reply);
      }
    }
    next(to);
    run();
  };

  const typed = (text: string) => {
    const s = a.steps[at];
    if (waiting === "open" || waiting === "next") {
      if (!splits(s)) return act("go");
      const picked = matchChoice(text, pathChoices(s));
      if (picked) return act("go", picked.key);
    }
    if (waiting === "follow" && (follows || tries < MAX_TRIES)) return act("go");
    if (waiting === "newsletter" && (saysYes(text) || saysNo(text))) return act(saysYes(text) ? "go" : "no");
    if (waiting === "email" && s.type === "ask_email") {
      opened = true;
      const found = extractEmail(text);
      const question = a.steps[saidYes];
      if (!found && !(s.allow_skip && saysSkip(text)) && question?.type === "newsletter_optin" && saysNo(text)) { // they change their mind
        if (question.no_reply) say(question.no_reply);
        noEmail = true; waiting = null; tries = 0;
        at = insteadOfEmail(a.steps, saidYes, at);
        return run();
      }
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
    else if (x.do === "link") note(`John opens ${where(choices(a.steps[x.step]).find((c) => c.key === x.key)?.link_url || buttonLink(a.steps[x.step], a))}`);
    else if (waiting) {
      const picked = x.do === "pick" ? pathChoices(a.steps[at]).find((c) => c.key === x.key) : undefined;
      const what = x.do === "pick" ? "go" : x.do;
      note(`John taps “${picked?.label ?? labelOf(a.steps[at], what)}”`);
      act(what, picked?.key);
    }
  }
  return { items, waiting: waiting ? { step: at, for: waiting } : null };
}

/** The buttons of a message as they are in the chat. */
export const buttonsOf = (s: Step, step: number): Button[] =>
  choices(s).map((c) => ({ label: c.label || (c.action === "link" ? "Open" : "Next"), answer: c.action === "link" ? { do: "link", step, key: c.key } : splits(s) ? { do: "pick", key: c.key } : { do: "go" } }));

const labelOf = (s: Step, what: "go" | "no") =>
  s.type === "opening_dm" || s.type === "message" ? choices(s).find((c) => c.action === "next")?.label || "Next" : s.type === "follow_gate" ? s.confirm_button_label : s.type === "newsletter_optin" ? (what === "go" ? s.yes_label : s.no_label) : s.type === "ask_email" ? s.skip_label : "";

/** What someone does who says yes to everything, until the conversation waits at this step. For a tap in the whole conversation. */
export function answersUntil(a: Automation, follower: boolean, step: number): Answer[] {
  const answers: Answer[] = [];
  /** The button that leads to the step, when it is on a path. */
  const wayTo = (from: number) => {
    for (let path = a.steps[step]?.in; path; path = a.steps[parentOf(a.steps, path)]?.in) if (parentOf(a.steps, path) === from) return path.split(".")[1];
  };
  for (let n = 0; n < 60; n++) {
    const { waiting } = play(a, follower, answers, () => "");
    if (!waiting || waiting.step >= step) break;
    const key = wayTo(waiting.step);
    if (waiting.for === "follow") answers.push({ do: "follow" }, { do: "go" });
    else if (waiting.for === "email") answers.push({ do: "text", text: PERSON.email });
    else answers.push(key === "no" ? { do: "no" } : key && key !== "yes" ? { do: "pick", key } : { do: "go" });
  }
  return answers;
}
