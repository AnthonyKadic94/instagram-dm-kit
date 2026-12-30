/** How a typed reply is understood. Used by the engine and by the phone preview in the editor, so both do the same. */
export function extractEmail(text: string) {
  const m = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return m ? m[0].toLowerCase() : null;
}
export const saysSkip = (text: string) => /^(skip|no|nope|nein)\b/i.test(text);
export const saysYes = (text: string) => /^(y|yes|ja|yep|yeah|sure|ok|okay|please|si|oui)\b/i.test(text);
export const saysNo = (text: string) => /^(n|no|nope|nein|nah|non|later|maybe later|not now)\b/i.test(text);
/** So often someone is answered when they write something else than what was asked. */
export const MAX_TRIES = 3;

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The same words; capitals, emoji and punctuation don't matter. */
export const sameWords = (a: string, b: string) => !!plain(a) && plain(a) === plain(b);
/** Which of several buttons someone means who writes instead of tapping: its number, its text or a part of it, or yes/no. Null when that isn't clear. */
export function matchChoice<T extends { label: string }>(text: string, buttons: T[]): T | null {
  const said = plain(text);
  if (!said) return null;
  if (/^\d$/.test(said)) return buttons[Number(said) - 1] ?? null;
  const only = (test: (label: string) => boolean) => {
    const found = buttons.filter((b) => test(plain(b.label)));
    return found.length === 1 ? found[0] : null;
  };
  const within = (part: string, whole: string) => !!part && ` ${whole} `.includes(` ${part} `);
  return only((l) => l === said) ?? only((l) => within(said, l)) ?? only((l) => within(l, said))
    ?? (saysYes(said) ? only(saysYes) : null) ?? (saysNo(said) ? only(saysNo) : null);
}
