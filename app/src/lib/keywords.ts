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

export function matchesKeyword(text: string, keywords: string[], mode: "contains" | "exact" | "any" = "contains") {
  if (mode === "any") return true;
  const t = normalize(text);
  if (!t) return false;
  return keywords.some((k) => {
    const kw = normalize(k);
    if (!kw) return false;
    if (mode === "exact") return t === kw;
    return ` ${t} `.includes(` ${kw} `); // whole-word match
  });
}
