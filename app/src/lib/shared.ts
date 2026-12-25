/** Works out what someone shared in a DM, so the inbox can show a preview. No secrets here: also used in the browser. */

export type SharedItem =
  | { kind: "reel" | "post"; url: string; cover: string; title?: string }
  | { kind: "profile"; url: string; username: string }
  | { kind: "image" | "video" | "audio" | "file"; url: string; title?: string; story?: boolean };

export type StoredAttachment = { type?: string; payload?: { url?: string; title?: string } | null };

const NOT_A_PROFILE = new Set(["about", "accounts", "api", "ar", "archive", "challenge", "developer", "direct", "directory", "emails", "explore", "legal", "oauth", "p", "press", "privacy", "reel", "reels", "s", "share", "stories", "terms", "tv", "web"]);

function webUrl(raw?: string | null): URL | null {
  try {
    const url = new URL(raw || "");
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** A link to a reel, post or profile on instagram.com; null for anything else. */
export function instagramLink(raw?: string | null): Extract<SharedItem, { kind: "reel" | "post" | "profile" }> | null {
  const url = webUrl(raw);
  if (!url || !/^(www\.|m\.)?instagram\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const at = parts.findIndex((p) => ["reel", "reels", "p", "tv"].includes(p.toLowerCase()));
  // /reel/CODE, or /username/reel/CODE
  if ((at === 0 || at === 1) && /^[\w-]{5,}$/.test(parts[at + 1] || "")) {
    const code = parts[at + 1];
    const kind = parts[at].toLowerCase().startsWith("reel") ? "reel" : "post";
    return { kind, url: `https://www.instagram.com/${kind === "reel" ? "reel" : "p"}/${code}/`, cover: `https://www.instagram.com/p/${code}/media/?size=m` };
  }
  if (parts.length === 1 && /^[\w.]{1,30}$/.test(parts[0]) && !NOT_A_PROFILE.has(parts[0].toLowerCase())) {
    const username = parts[0].toLowerCase();
    return { kind: "profile", url: `https://www.instagram.com/${username}/`, username };
  }
  return null;
}

function fromAttachment(a: StoredAttachment): SharedItem | null {
  const url = webUrl(a.payload?.url);
  if (!url) return null;
  const title = a.payload?.title?.trim() || undefined;
  const ig = instagramLink(url.href);
  if (ig) return ig.kind === "profile" ? ig : { ...ig, title };
  const type = a.type || "";
  if (type === "video" || type === "audio" || type === "file") return { kind: type, url: url.href, title };
  if (type === "ig_reel" || type === "reel") return { kind: "video", url: url.href, title };
  if (type === "image" || type === "share" || type === "ig_post" || type === "story_mention") return { kind: "image", url: url.href, title, story: type === "story_mention" };
  return { kind: "file", url: url.href, title };
}

const LINK = /(https?:\/\/[^\s<>"]+)/g;

/** Splits a message into plain pieces and links, so links can be tapped. */
export function textParts(text: string): { text: string; href?: string }[] {
  return text.split(LINK).filter(Boolean).flatMap((piece) => {
    if (!/^https?:\/\//.test(piece)) return [{ text: piece }];
    const link = piece.replace(/[.,!?;:)\]'’”]+$/, "");
    if (!webUrl(link)) return [{ text: piece }];
    const rest = piece.slice(link.length);
    return [{ text: link, href: link }, ...(rest ? [{ text: rest }] : [])];
  });
}

/** Everything in a message that deserves a preview: attachments first, then Instagram links in the text. */
export function sharedItems(m: { text: string | null; payload: { attachments?: StoredAttachment[] } | null }): SharedItem[] {
  const attached = Array.isArray(m.payload?.attachments) ? m.payload.attachments.map(fromAttachment) : [];
  const linked = textParts(m.text || "").map((p) => instagramLink(p.href));
  const seen = new Set<string>();
  return [...attached, ...linked].filter((i): i is SharedItem => !!i && !seen.has(i.url) && !!seen.add(i.url)).slice(0, 10);
}
