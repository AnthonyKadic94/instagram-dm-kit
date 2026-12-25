import { buttonAction, type Automation } from "@/lib/types";
import { quoted } from "@/lib/caption";

/** What starts it, in one sentence. */
export function when(a: Automation) {
  const any = a.match_mode === "any" || !a.keywords.length;
  const words = quoted(a.keywords);
  if (a.trigger_type === "comment") return any ? "Someone leaves any comment" : `Someone comments ${words}`;
  if (a.trigger_type === "dm_keyword") return any ? "Someone sends you any DM" : `Someone DMs you ${words}`;
  if (a.trigger_type === "story_reply") return any ? "Someone replies to your story" : `Someone replies ${words} to your story`;
  return `Someone opens your ig.me link${a.keywords.length ? ` (${a.keywords.join(", ")})` : ""}`;
}

/** What they get, in one sentence. */
export function gets(a: Automation) {
  const n = a.steps.filter((s) => "text" in s).length;
  const link = a.steps.find((s) => buttonAction(s) === "link");
  const label = link && (link.type === "message" ? link.link_label : link.type === "opening_dm" || link.type === "deliver" ? link.button_label : "");
  const email = a.steps.some((s) => s.type === "ask_email") ? ", and you ask for their email" : "";
  return `They get ${n === 1 ? "1 DM" : `up to ${n} DMs`}${label ? ` with the button “${label}”` : ""}${email}`;
}
