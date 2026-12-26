import { normalize } from "./keywords";
import { mediaIds, needsReel, triggersOf, type Automation, type Trigger } from "./types";

/** What decides when an automation starts. */
export type Starter = Pick<Automation, "id" | "name" | "trigger_type" | "also" | "stories" | "keywords" | "match_mode" | "media_id">;
export type Clash = { id: string; name: string; text: string };
export const CLASH_SHORT = "Keyword already in use";

const PLACE: Record<Trigger, string> = { comment: "on the same reel or post", dm_keyword: "for DMs", story_reply: "on the same story", ref_link: "for your DM link" };

/** Both on everything, or both on the same chosen one. One that was chosen goes before "any", so those two can live together. */
const together = (a: string[], b: string[]) => (!a.length && !b.length) || a.some((x) => b.includes(x));

function samePlace(t: Trigger, a: Starter, b: Starter) {
  if (t === "comment") return !needsReel(a) && !needsReel(b) && together(mediaIds(a), mediaIds(b));
  if (t === "story_reply") return together(a.stories ?? [], b.stories ?? []);
  return true;
}
function sameWord(t: Trigger, a: Starter, b: Starter): string | null {
  const any = (x: Starter) => t !== "ref_link" && x.match_mode === "any";
  if (any(a) && any(b)) return "Any text";
  if (any(a) || any(b)) return null; // a keyword goes before "any text"
  const taken = new Set(b.keywords.map(normalize).filter(Boolean));
  const word = a.keywords.find((k) => taken.has(normalize(k)));
  return word ? `“${word.trim()}”` : null;
}

/** The first live automation that starts with the same keyword in the same place: nobody could tell which of the two should answer. */
export function clashOf(a: Starter, live: Starter[]): Clash | null {
  for (const b of live) {
    if (b.id === a.id) continue;
    for (const t of triggersOf(a)) {
      if (!triggersOf(b).includes(t) || !samePlace(t, a, b)) continue;
      const word = sameWord(t, a, b);
      if (word) return { id: b.id, name: b.name, text: `${word} already starts “${b.name}” ${PLACE[t]}.` };
    }
  }
  return null;
}
