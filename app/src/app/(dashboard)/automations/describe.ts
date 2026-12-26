import { afterChoice, buttonAction, nextStep, pathChoices, triggersOf, type Automation } from "@/lib/types";
import { quoted } from "@/lib/caption";

const HOW = { comment: "comments", dm_keyword: "sends you a DM", story_reply: "replies to any story", ref_link: "opens your DM link" };

/** What starts it, in one sentence. */
export function when(a: Automation) {
  const any = a.match_mode === "any";
  if (!any && !a.keywords.length) return "No keyword yet"; // a draft
  const words = quoted(a.keywords);
  if (a.also?.length) {
    const ways = triggersOf(a).map((t) => (t === "story_reply" && a.stories?.length ? "replies to the story you chose" : HOW[t]));
    return `Someone ${ways.slice(0, -1).join(", ")} or ${ways.at(-1)}${any ? "" : ` with ${words}`}`;
  }
  if (a.trigger_type === "comment") return any ? "Someone leaves any comment" : `Someone comments ${words}`;
  if (a.trigger_type === "dm_keyword") return any ? "Someone sends you any DM" : `Someone DMs you ${words}`;
  if (a.trigger_type === "story_reply") return `Someone replies ${any ? "" : `${words} `}to ${a.stories?.length ? "the story you chose" : "any story"}`;
  return `Someone opens your DM link${a.keywords.length ? ` (${a.keywords.join(", ")})` : ""}`;
}

/** What they get, in one sentence. */
export function gets(a: Automation) {
  // The longest way through: nobody gets the messages of two paths.
  const longest = (i: number): number => (i >= a.steps.length ? 0 : ("text" in a.steps[i] ? 1 : 0) + Math.max(...(pathChoices(a.steps[i]).length ? pathChoices(a.steps[i]).map((c) => longest(afterChoice(a.steps, i, c.key))) : [longest(nextStep(a.steps, i))])));
  const n = longest(0);
  if (!n) return "No messages yet";
  const link = a.steps.find((s) => buttonAction(s) === "link");
  const label = link && (link.type === "message" ? link.link_label : link.type === "opening_dm" || link.type === "deliver" ? link.button_label : "");
  const email = a.steps.some((s) => s.type === "ask_email") ? ", and you ask for their email" : "";
  return `They get ${n === 1 ? "1 DM" : `up to ${n} DMs`}${label ? ` with the button “${label}”` : ""}${email}`;
}
