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
