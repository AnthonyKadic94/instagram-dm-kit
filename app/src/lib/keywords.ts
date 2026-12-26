/** Lowercase, strip accents/punctuation/emoji so "Agent!!", "AGENT 🔥" and "agent" all match. */
export function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Mode = "contains" | "exact" | "any";
/** How precisely a text fits: the length of the longest keyword in it, 0 for "any text", -1 when it doesn't fit. */
export function matchStrength(text: string, keywords: string[], mode: Mode = "contains") {
  if (mode === "any") return 0;
  const t = normalize(text);
  const fits = keywords.map(normalize).filter((k) => k && (mode === "exact" ? t === k : ` ${t} `.includes(` ${k} `))); // whole words
  return Math.max(-1, ...fits.map((k) => k.length));
}
export const matchesKeyword = (text: string, keywords: string[], mode: Mode = "contains") => matchStrength(text, keywords, mode) >= 0;
