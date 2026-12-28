import { unstable_cache } from "next/cache";
import "server-only";
import { withAccount } from "./account-scope";
import { currentAccount, firstAccountOnly } from "./accounts";
import { db } from "./supabase/admin";

/**
 * Thin client for the Instagram API with Unified Login (graph.facebook.com).
 * Apps created since late 2026 can only use this setup; graph.instagram.com rejects its tokens.
 * `/me` is the system user here, so always address the Instagram account by its id.
 * Docs: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/overview
 */
const VERSION = process.env.META_GRAPH_VERSION || "v27.0";
const BASE = `https://graph.facebook.com/${VERSION}`;

export type Button =
  | { type: "postback"; title: string; payload: string }
  | { type: "web_url"; title: string; url: string };

export type Recipient = { id: string } | { comment_id: string };

type Creds = { token: string; igUserId: string; username: string | null };
const cached = new Map<number, { creds: Creds; at: number }>(); // per Instagram account

export async function getCreds(): Promise<Creds> {
  const account = await currentAccount();
  const last = cached.get(account);
  if (last && Date.now() - last.at < 60_000) return last.creds;
  const { data } = await db().from("settings").select("access_token, ig_user_id, ig_username").eq("id", 1).single();
  const token = data?.access_token || (await firstAccountOnly(process.env.IG_ACCESS_TOKEN));
  const igUserId = data?.ig_user_id || (await firstAccountOnly(process.env.IG_USER_ID));
  if (!token || !igUserId) throw new Error("Instagram is not connected: set IG_ACCESS_TOKEN and IG_USER_ID (or save them in Settings).");
  const creds = { token, igUserId, username: data?.ig_username ?? null };
  cached.set(account, { creds, at: Date.now() });
  return creds;
}

export function clearCredsCache() {
  cached.clear();
}

export class IgError extends Error {
  constructor(message: string, public code?: number, public subcode?: number, public raw?: unknown) {
    super(message);
  }
}

/** Instagram is slow, overloaded or offline (or our own connection is): trying again later can work. */
export const isTemporary = (e: unknown) => !(e instanceof IgError) || [1, 2, 4, 17, 32, 613].includes(e.code ?? 0) || (e.code === undefined && /API 5\d\d/.test(e.message));

/** Another kind of message won't help now. With "unknown error" (1 and 2) it can: Instagram also says that about buttons it refuses. */
export const isUnreachable = (e: unknown) => isTemporary(e) && !(e instanceof IgError && [1, 2].includes(e.code ?? 0));

async function call<T = unknown>(path: string, init: { method?: string; body?: unknown; token?: string; query?: Record<string, string> } = {}): Promise<T> {
  const token = init.token ?? (await getCreds()).token;
  const url = new URL(`${BASE}${path}`); // only ever Meta: the token goes along
  for (const [k, v] of Object.entries(init.query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.method || (init.body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000), // a request that hangs would use up the time of the whole function
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message: string; code?: number; error_subcode?: number } };
  if (!res.ok || json.error) {
    const e = json.error;
    throw new IgError(e?.message || `Instagram API ${res.status}`, e?.code, e?.error_subcode, json);
  }
  return json as T;
}

// ------------------------------------------------------------------ sending

async function send(recipient: Recipient, message: unknown) {
  const { igUserId } = await getCreds();
  return call<{ recipient_id?: string; message_id?: string }>(`/${igUserId}/messages`, {
    body: { recipient, message },
  });
}

export function sendText(recipient: Recipient, text: string) {
  return send(recipient, { text });
}

/**
 * Text with up to 3 buttons. Tries the button template first, then the
 * generic template, then plain text + quick replies (postback buttons only),
 * so a message still goes out if Meta rejects a template type.
 */
export async function sendButtons(recipient: Recipient, text: string, buttons: Button[]) {
  try {
    return await send(recipient, {
      attachment: { type: "template", payload: { template_type: "button", text: text.slice(0, 640), buttons } },
    });
  } catch (e) {
    if (e instanceof IgError && isPermanentRecipientError(e)) throw e;
    if (isUnreachable(e)) throw e; // nothing wrong with the template: the engine tries the same message again later
    // The generic template only fits 160 characters; for a longer private reply the caller's plain-text fallback is better.
    if ("comment_id" in recipient && text.length > 160) throw e;
    try {
      return await send(recipient, {
        attachment: {
          type: "template",
          payload: { template_type: "generic", elements: [{ title: text.slice(0, 80), subtitle: text.length > 80 ? text.slice(80, 160) : undefined, buttons }] },
        },
      });
    } catch (e2) {
      if ("comment_id" in recipient) throw e2; // private replies allow one message only
      const links = buttons.filter((b): b is Extract<Button, { type: "web_url" }> => b.type === "web_url");
      const postbacks = buttons.filter((b): b is Extract<Button, { type: "postback" }> => b.type === "postback");
      const body = links.length ? `${text}\n\n${links.map((l) => `${l.title}: ${l.url}`).join("\n")}` : text;
      if (!postbacks.length) return sendText(recipient, body);
      return sendQuickReplies(recipient, body, postbacks.map((p) => ({ title: p.title, payload: p.payload })));
    }
  }
}

export function sendQuickReplies(recipient: Recipient, text: string, options: { title: string; payload: string }[]) {
  return send(recipient, {
    text,
    quick_replies: options.slice(0, 13).map((o) => ({ content_type: "text", title: o.title.slice(0, 20), payload: o.payload })),
  });
}

/** The file itself in the chat. Instagram downloads it from the url. Images up to 8 MB, the rest 25 MB; "file" is PDF only. */
export function sendAttachment(recipient: Recipient, type: "file" | "image" | "video" | "audio", url: string) {
  return send(recipient, { attachment: { type, payload: { url } } });
}

/** Public reply under a comment. */
export function replyToComment(commentId: string, message: string) {
  return call(`/${commentId}/replies`, { body: { message } });
}

function isPermanentRecipientError(e: IgError) {
  // 551 = user unavailable, 10 / 2534022 = outside allowed window
  return e.code === 551 || e.subcode === 2534022;
}

// ------------------------------------------------------------------ reading

export type IgProfile = {
  id: string;
  username?: string;
  name?: string;
  profile_pic?: string;
  follower_count?: number;
  is_user_follow_business?: boolean;
  is_business_follow_user?: boolean;
};

/** Works only after the person has messaged you (e.g. tapped a button). */
export function getProfile(igsid: string) {
  return call<IgProfile>(`/${igsid}`, {
    query: { fields: "name,username,profile_pic,follower_count,is_user_follow_business,is_business_follow_user" },
  });
}

export type IgMedia = {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  permalink: string;
  thumbnail_url?: string;
  media_url?: string;
  timestamp: string;
  comments_count?: number;
  like_count?: number;
  shares_count?: number;
};

/** The ids of the newest posts. */
export async function newestPosts(limit: number) {
  const { igUserId } = await getCreds();
  const { data } = await call<{ data?: { id: string }[] }>(`/${igUserId}/media`, { query: { fields: "id", limit: String(limit) } });
  return (data || []).map((m) => m.id);
}

/** The newest comments under one post (not the replies to them). */
export async function newestComments(mediaId: string) {
  type Comment = { id: string; text?: string; timestamp: string; from?: { id: string; username?: string } };
  const { data } = await call<{ data?: Comment[] }>(`/${mediaId}/comments`, { query: { fields: "id,text,timestamp,from{id,username}", limit: "50" } });
  return data || [];
}

async function fetchMedia(limit: number) {
  const { igUserId } = await getCreds();
  const res = await call<{ data: IgMedia[] }>(`/${igUserId}/media`, {
    query: { fields: "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,comments_count,like_count,shares_count", limit: String(limit) },
  });
  return res.data;
}

/** Views per post id. null = the token lacks instagram_manage_insights (the only way to read views). */
async function fetchViews(limit: number): Promise<Record<string, number> | null> {
  type Insights = { data?: { values?: { value?: number }[] }[] };
  const views = (i?: Insights) => i?.data?.[0]?.values?.[0]?.value;
  const { igUserId } = await getCreds();
  const out: Record<string, number> = {};
  const add = (id: string, v?: number) => void (typeof v === "number" && (out[id] = v));
  try {
    const { data } = await call<{ data: { id: string; insights?: Insights }[] }>(`/${igUserId}/media`, { query: { fields: "id,insights.metric(views)", limit: String(limit) } });
    for (const m of data) add(m.id, views(m.insights));
  } catch (e) {
    if (e instanceof IgError && (e.code === 10 || e.code === 200)) return null;
    // One old post without statistics makes the combined request fail: then ask per post.
    const media = await listMedia(limit);
    await Promise.all(media.map((m) => call<Insights>(`/${m.id}/insights`, { query: { metric: "views" } }).then((i) => add(m.id, views(i)), () => {})));
  }
  return out;
}

export type IgAccount = { id: string; username: string; name?: string; profile_picture_url?: string; followers_count?: number };

export type PublicProfile = { username: string; name?: string; picture?: string; followers?: number };

/** Public details of a business or creator account. Personal accounts are not available: null. */
async function fetchPublicProfile(username: string): Promise<PublicProfile | null> {
  if (!/^[a-z0-9._]{1,30}$/.test(username)) return null;
  const { igUserId } = await getCreds();
  try {
    const { business_discovery: b } = await call<{ business_discovery?: { username: string; name?: string; profile_picture_url?: string; followers_count?: number } }>(`/${igUserId}`, {
      query: { fields: `business_discovery.username(${username}){username,name,profile_picture_url,followers_count}` },
    });
    return b ? { username, name: b.name, picture: b.profile_picture_url, followers: b.followers_count } : null;
  } catch (e) {
    if (e instanceof IgError && e.code === 110) return null; // personal account, or it doesn't exist
    throw e;
  }
}

/** The connected account (also proves the stored token still works). */
async function fetchMe() {
  const { igUserId } = await getCreds();
  return call<IgAccount>(`/${igUserId}`, { query: { fields: "id,username,name,profile_picture_url,followers_count" } });
}

/** The username that is connected now, also when its token no longer works. */
async function currentName() {
  const { data } = await db().from("settings").select("ig_username").eq("id", 1).single();
  return (data?.ig_username as string | null) || (await firstAccountOnly(process.env.IG_USERNAME));
}

/** Finds the Instagram account a new token was generated for. `taken` = ids that are in this app already, when adding another one. */
export async function getTokenAccount(token: string, taken?: (string | null)[]): Promise<IgAccount> {
  const { data } = await call<{ data: IgAccount[] }>("/me/assigned_instagram_accounts", { token, query: { fields: "id,username" } });
  if (!data?.length) throw new Error("This token has no Instagram account attached. Generate it again and select your Instagram account.");
  if (data.length === 1) return data[0];
  const others = taken && data.filter((a) => !taken.includes(a.id));
  if (others?.length === 1) return others[0];
  const wanted = taken ? "" : ((await currentName()) || "").replace(/^@/, "").toLowerCase();
  const match = data.find((a) => a.username.toLowerCase() === wanted);
  if (match) return match;
  throw new Error(`This token covers several accounts (${data.map((a) => "@" + a.username).join(", ")}). Generate it again and select only one.`);
}

export const WEBHOOK_FIELDS = ["comments", "messages", "messaging_postbacks", "messaging_referral", "live_comments"];

// ---- for the health check

export async function getSubscribedFields() {
  const { igUserId } = await getCreds();
  const { data } = await call<{ data: { subscribed_fields?: string[] }[] }>(`/${igUserId}/subscribed_apps`);
  return (data || []).flatMap((d) => d.subscribed_fields || []);
}

export async function getGrantedPermissions() {
  const { data } = await call<{ data: { permission: string; status: string }[] }>("/me/permissions");
  return (data || []).filter((p) => p.status === "granted").map((p) => p.permission);
}

export type IgComment = { id: string; text?: string; timestamp: string; username?: string; from?: { id: string; username?: string } };
/** Newest 50 comments under a post. */
export async function getRecentComments(mediaId: string) {
  const { data } = await call<{ data: IgComment[] }>(`/${mediaId}/comments`, { query: { fields: "id,text,timestamp,username,from", limit: "50" } });
  return data || [];
}

/** Subscribe the account to webhook fields (needed once after connecting). */
export async function subscribeApp() {
  const { igUserId } = await getCreds();
  return call(`/${igUserId}/subscribed_apps`, {
    method: "POST",
    query: { subscribed_fields: WEBHOOK_FIELDS.join(",") },
  });
}

/** Instagram stops sending comments and messages of this account to the app. */
export async function unsubscribeApp() {
  const { igUserId } = await getCreds();
  return call(`/${igUserId}/subscribed_apps`, { method: "DELETE" });
}

// ------------------------------------------------------------------ signature check

export async function verifySignature(rawBody: string, header: string | null) {
  const secret = process.env.IG_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production"; // allow local testing only
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const hex = Buffer.from(sig).toString("hex");
  const given = header.slice(7);
  if (given.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

// ---- cached reads for the dashboard: Instagram is slow (1-2.5 s), so pages show the last copy instantly and refresh it in the background.
export const IG_CACHE_TAG = "instagram";
// The account is part of what is remembered, so one never sees the posts of another.
const cachedMedia = unstable_cache((account: number, limit: number) => withAccount(account, () => fetchMedia(limit)), ["ig-media-v3"], { revalidate: 120, tags: [IG_CACHE_TAG] });
const cachedMe = unstable_cache((account: number) => withAccount(account, fetchMe), ["ig-me-v2"], { revalidate: 300, tags: [IG_CACHE_TAG] });
const cachedProfile = unstable_cache((account: number, username: string) => withAccount(account, () => fetchPublicProfile(username)), ["ig-public-profile-v2"], { revalidate: 86400, tags: [IG_CACHE_TAG] });
export async function publicProfile(username: string) {
  return cachedProfile(await currentAccount(), username);
}
export async function listMedia(limit = 30) {
  return cachedMedia(await currentAccount(), limit);
}
const cachedViews = unstable_cache((account: number, limit: number) => withAccount(account, () => fetchViews(limit)), ["ig-views-v2"], { revalidate: 300, tags: [IG_CACHE_TAG] });
/** Not from the cache, for the nightly count. */
export const fetchViewsNow = fetchViews;
export type IgStory = { id: string; media_type?: string; timestamp: string; permalink?: string; thumbnail_url?: string; media_url?: string };
/** The stories that are online now, newest first. Not from the cache: a new one has to be there right away. */
export async function listStories() {
  const { igUserId } = await getCreds();
  const { data } = await call<{ data?: IgStory[] }>(`/${igUserId}/stories`, { query: { fields: "id,media_type,timestamp,permalink,thumbnail_url,media_url" } });
  return (data || []).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}
export async function listViews(limit = 50) {
  return cachedViews(await currentAccount(), limit);
}
export async function getMe() {
  return cachedMe(await currentAccount());
}
/** Uncached, for health checks. */
export const getMeFresh = fetchMe;
