import { matchesKeyword, normalize } from "./keywords";
import { mediaIds, type Automation } from "./types";

const QUOTED = /[“”„"«‟]\s*([^“”„"«»‟\n]{1,40}?)\s*[“”"»‟]|(?<![\p{L}\p{N}])['‘‚]([^'‘’‚\n]{1,40}?)['’‘](?![\p{L}\p{N}])/u;
const ASKS = /(?<![\p{L}\p{N}])(comment|reageer|kommentiere|kommentier)(?![\p{L}\p{N}])/giu;
/** Also used in ordinary sentences, so these only count when the line promises something in return. */
const MAYBE = /(?<![\p{L}\p{N}])(say|type|write|drop|leave|reply|typ|zeg|schrijf|schreib|schreibe)(?![\p{L}\p{N}])/giu;
const PROMISE = /(?<![\p{L}\p{N}])(dms?|send|sent|link|stuur|schick\p{L}*|bericht)(?![\p{L}\p{N}])/iu;
const NOT_A_WORD = new Set(["A", "I", "AND", "OR", "YOUR", "YOU", "THE", "THIS", "THAT", "BELOW", "DOWN", "NOW", "HERE", "IF", "IN", "ON", "FOR", "ME", "MY", "WITH", "WHAT", "TO", "ANY", "DM", "PS", "OK"]);

/** The words a caption asks people to comment: Comment “Map please”, comment the word GUIDE, Say something nice + “Map” and I'll DM you. */
export function askedWords(caption?: string | null): string[] {
  const found: string[] = [];
  const add = (w: string) => {
    const word = w.trim().replace(/[.,!?:;]+$/, "");
    if (!normalize(word) || word.split(/\s+/).length > 4) return false;
    if (!found.some((f) => normalize(f) === normalize(word))) found.push(word);
    return true;
  };
  for (const line of (caption || "").split("\n")) {
    const shouting = !/\p{Ll}/u.test(line); // all capitals: a capital word says nothing
    const verbs = [...line.matchAll(ASKS), ...(PROMISE.test(line) ? line.matchAll(MAYBE) : [])];
    for (const verb of verbs) {
      const after = line.slice(verb.index + verb[0].length);
      let q = after.match(QUOTED);
      // Same sentence, and close by.
      if (q && q.index! <= 80 && !/[.!?…](\s|$)/.test(after.slice(0, q.index))) {
        let rest = after;
        while (q && add(q[1] ?? q[2])) {
          rest = rest.slice(q.index! + q[0].length);
          const next: RegExpMatchArray | null = rest.match(QUOTED);
          q = next && /^\s*(,|\/|or|of|oder|&|and|en|und)\s*$/i.test(rest.slice(0, next.index)) ? next : null; // “map” or “guide”
        }
        continue;
      }
      if (!ASKS.test(verb[0])) { ASKS.lastIndex = 0; continue; }
      ASKS.lastIndex = 0;
      const named = after.match(/^\s*(?:down\s+|below\s+)?(?:with\s+|met\s+|mit\s+)?(?:the\s+|het\s+|das\s+)?(?:word|keyword|woord|wort)\s*:?\s+([\p{L}\p{N}][\p{L}\p{N}-]*)/iu);
      if (named) { add(named[1]); continue; }
      const capitals = !shouting && after.match(/^\s*:?\s*(?:with\s+|met\s+|mit\s+)?([\p{Lu}\p{N}][\p{Lu}\p{N}-]+)(?![\p{L}\p{N}])/u);
      if (capitals && /\p{Lu}/u.test(capitals[1]) && !NOT_A_WORD.has(capitals[1])) add(capitals[1]);
    }
  }
  return found;
}

type Auto = Pick<Automation, "id" | "name" | "active" | "keywords" | "match_mode"> & { media_id?: string | null };
export type Unanswered = { words: string[]; /** Live on other posts and would answer these words. */ helper: { id: string; name: string } | null };

/** The words this post asks for that no live comment automation answers; null when all is well. autos: comment automations only. */
export function unanswered(post: { id: string; caption?: string | null }, autos: Auto[]): Unanswered | null {
  const answers = (a: Auto, w: string) => a.active && matchesKeyword(w, a.keywords, a.match_mode);
  const here = autos.filter((a) => !a.media_id || mediaIds(a).includes(post.id));
  const words = askedWords(post.caption).filter((w) => !here.some((a) => answers(a, w)));
  if (!words.length) return null;
  const helper = autos.find((a) => a.match_mode !== "any" && words.every((w) => answers(a, w)));
  return { words, helper: helper ? { id: helper.id, name: helper.name } : null };
}

export const quoted = (words: string[]) => words.map((w) => `“${w}”`).join(" or ");
