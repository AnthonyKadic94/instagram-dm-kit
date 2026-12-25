import "server-only";
import { db } from "./supabase/admin";
import { emailEnabled } from "./email";
import { getGrantedPermissions, getMeFresh, getRecentComments, getSubscribedFields, isTemporary, listMedia, WEBHOOK_FIELDS } from "./instagram";
import { matchesKeyword } from "./keywords";
import { buttonAction, buttonLink, flowProblems, mediaIds, type Automation } from "./types";

/** ok = works, warn = worth knowing, broken = people don't get their DM until something is done, skipped = can't be checked now. */
export type Check = {
  id: string;
  name: string;
  status: "ok" | "warn" | "broken" | "skipped";
  /** What is wrong and what it means, in plain words. */
  problem?: string;
  /** What to do, one step per line. */
  steps?: string[];
  fix?: { label: string; href: string } | { label: string; action: HealthFix };
};
export type HealthFix = "subscribe" | "retry";
export type HealthReport = { at: string; checks: Check[] };

const DAY = 86400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const META = ["Open developers.facebook.com/apps in Chrome and click your app.", "In the left sidebar, click “Use cases”. Next to “Manage messaging & content on Instagram”, click “Customize”.", "Click “API setup with Unified login”."];

function newTokenSteps(username: string) {
  return [
    ...META,
    `Under “2. Generate access tokens”, click “Generate token” in the row ${username}. Choose your business portfolio, tick only ${username}, and keep all permissions switched on.`,
    "Copy the long code that starts with EAA. It is shown only once.",
    "In this app, open Settings, paste the code under “Access token” and click “Save settings”.",
    "In Settings, click “Subscribe account to webhooks”.",
  ];
}

function limit<T>(p: Promise<T>, ms = 9000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("no answer in time")), ms)))]).finally(() => clearTimeout(timer));
}

const temporary = (id: string, name: string): Check => ({ id, name, status: "warn", problem: "Instagram isn't answering right now. This is usually temporary.", steps: ["Wait a few minutes and click “Check again”."] });

/** Checks everything the app needs to answer a comment. Never throws. */
export async function runHealth(): Promise<HealthReport> {
  const at = new Date().toISOString();
  let s: { ig_username: string | null; global_pause: boolean } | null = null;
  try {
    const { data, error } = await limit(Promise.resolve(db().from("settings").select("ig_username, global_pause").eq("id", 1).single()));
    if (error) throw new Error(error.message);
    s = data;
  } catch {
    return {
      at,
      checks: [{
        id: "database", name: "Database", status: "broken",
        problem: "The app can't reach its database (Supabase), so nothing works: no replies, no contacts and no statistics.",
        steps: ["Open supabase.com/dashboard and log in.", "Click your project. If it says “Paused”, click “Restore project” and wait a few minutes.", "If it isn't paused, check status.supabase.com for an outage.", "Come back here and click “Check again”."],
        fix: { label: "Open Supabase", href: "https://supabase.com/dashboard" },
      }],
    };
  }

  const { data } = await db().from("automations").select("*").eq("active", true);
  const live = (data || []) as Automation[];
  const username = s?.ig_username || "your account";
  const groups = await Promise.all([instagram(live, username), webhookAddress(), queue(), failedRuns(), automations(live)]);
  const checks: Check[] = [{ id: "database", name: "Database", status: "ok" }, ...groups.flat()];
  if (s?.global_pause) checks.push({ id: "pause", name: "Global pause", status: "warn", problem: "Global pause is on, so nobody gets a reply.", steps: ["Open Settings, turn off “Global pause” and click “Save settings”."], fix: { label: "Open Settings", href: "/settings" } });
  return { at, checks };
}

async function instagram(live: Automation[], username: string): Promise<Check[]> {
  const names = { connection: "Access to Instagram", permissions: "Permissions for comments and DMs", subscription: "Notifications from Instagram", comments: "Comments with your keyword" };
  const skipped = (...ids: (keyof typeof names)[]) => ids.map((id): Check => ({ id, name: names[id], status: "skipped" }));
  try {
    await limit(getMeFresh());
  } catch (e) {
    // "not connected" is our own error: no key saved at all
    const none = e instanceof Error && e.message.startsWith("Instagram is not connected");
    if (!none && isTemporary(e)) return [temporary("connection", names.connection), ...skipped("permissions", "subscription", "comments")];
    return [
      {
        id: "connection", name: names.connection, status: "broken",
        problem: `The app has lost access to Instagram, so nobody gets a reply or a DM. ${none ? "There is no access token saved." : "The access token no longer works. This can happen after a password change, a security check, or when the app's access was removed."}`,
        steps: newTokenSteps(username), fix: { label: "Open Settings", href: "/settings#token" },
      },
      ...skipped("permissions", "subscription", "comments"),
    ];
  }

  const permissions = async (): Promise<Check> => {
    const base = { id: "permissions", name: names.permissions };
    try {
      const granted = await limit(getGrantedPermissions());
      const needed: Record<string, string> = { instagram_basic: "see your account", instagram_manage_comments: "read and answer comments", instagram_manage_messages: "send DMs" };
      const missing = Object.keys(needed).filter((p) => !granted.includes(p));
      if (!missing.length) return { ...base, status: "ok" };
      return { ...base, status: "broken", problem: `The app is no longer allowed to ${missing.map((m) => needed[m]).join(", ")}. Missing: ${missing.join(", ")}.`, steps: newTokenSteps(username), fix: { label: "Open Settings", href: "/settings#token" } };
    } catch {
      return temporary(base.id, base.name);
    }
  };

  const subscription = async (): Promise<Check> => {
    const base = { id: "subscription", name: names.subscription };
    try {
      const on = await limit(getSubscribedFields());
      const missing = WEBHOOK_FIELDS.filter((f) => f !== "live_comments" && !on.includes(f));
      if (!missing.length) return { ...base, status: "ok" };
      return { ...base, status: "broken", problem: `Instagram no longer tells the app about: ${missing.join(", ")}. Those comments or messages get no answer.`, steps: ["Click “Fix it now”. The app switches this back on by itself."], fix: { label: "Fix it now", action: "subscribe" } };
    } catch {
      return temporary(base.id, base.name);
    }
  };

  const ok: Check = { id: "connection", name: names.connection, status: "ok" };
  return Promise.all([ok, permissions(), subscription(), missedComments(live, names.comments, username)]);
}

/** The real test: comments that are on Instagram with a live keyword, but that never reached the app. */
async function missedComments(live: Automation[], name: string, username: string): Promise<Check> {
  const base = { id: "comments", name };
  const autos = live.filter((a) => a.trigger_type === "comment");
  if (!autos.length) return { ...base, status: "skipped" };
  try {
    const anyPost = autos.some((a) => !a.media_id) ? (await limit(listMedia(50))).slice(0, 5).map((m) => m.id) : [];
    const posts = [...new Set([...autos.flatMap(mediaIds), ...anyPost])].slice(0, 12);
    const [{ data: ev }, { data: raw }] = await Promise.all([
      db().from("events").select("meta").eq("type", "comment_received").gte("created_at", ago(4 * DAY)).order("created_at", { ascending: false }).limit(1000),
      // arrived but not handled yet: that is the queue's problem, not a missed comment
      db().from("webhook_events").select("payload").is("processed_at", null).limit(200),
    ]);
    const seen = new Set((ev || []).map((e) => (e.meta as { comment_id?: string })?.comment_id));
    for (const { payload } of raw || []) for (const c of payload?.entry?.[0]?.changes || []) seen.add(c.value?.id || c.value?.comment_id);
    const lists = await Promise.all(posts.map((id) => limit(getRecentComments(id)).then((c) => c.map((x) => ({ ...x, post: id })), () => []))); // a deleted post is no reason to alarm
    const missed = lists.flat().filter((c) => {
      const t = Date.parse(c.timestamp);
      if (seen.has(c.id) || c.username === username || c.from?.username === username) return false;
      if (t < Date.now() - 3 * DAY || t > Date.now() - 5 * 60_000) return false;
      // updated_at: before that moment the automation may have been off or different
      return autos.some((a) => t > Date.parse(a.updated_at) && (!a.media_id || mediaIds(a).includes(c.post)) && matchesKeyword(c.text || "", a.keywords, a.match_mode));
    });
    if (!missed.length) return { ...base, status: "ok" };
    return {
      ...base, status: "broken",
      problem: `${many(missed.length, "comment")} with your keyword in the last 3 days never reached the app, so ${missed.length === 1 ? "that person" : "those people"} got no DM. ${seen.size ? "Other comments did arrive. The usual reason is that your Meta app is still in development mode: then Instagram only passes on comments from people with a role in the app." : "No comments arrived at all in the last days."}`,
      steps: [
        "Open developers.facebook.com/apps in Chrome and look at the card of your app.",
        "If it says “Mode: In development”, the app must first be approved and published by Meta (business verification and App Review). Ask Claude to guide you through it.",
        `If it is already live: click the card, then “Use cases” → “Customize” → “API setup with Unified login” → “3. Configure webhooks”, and check that “comments” is subscribed.`,
        "Answer the people you missed by hand.",
      ],
      fix: { label: "Open Meta", href: "https://developers.facebook.com/apps/" },
    };
  } catch {
    return temporary(base.id, base.name);
  }
}

/** Calls our own public address the way Meta does. */
async function webhookAddress(): Promise<Check> {
  const base = { id: "webhook", name: "The address where Instagram delivers comments" };
  const app = (process.env.APP_URL || "").replace(/\/$/, "");
  const missing = ["APP_URL", "IG_VERIFY_TOKEN", "IG_APP_SECRET"].filter((k) => !process.env[k]);
  if (missing.length) return { ...base, status: "broken", problem: `A setting is missing on Vercel (${missing.join(", ")}). The app refuses Instagram's messages until it is back.`, steps: ["Open Claude Code in this project.", `Say: “${missing.join(" and ")} is missing on Vercel, please help me restore it.”`] };
  try {
    const q = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": process.env.IG_VERIFY_TOKEN!, "hub.challenge": "ok" });
    const ask = () => limit(fetch(`${app}/api/webhook?${q}`, { cache: "no-store", redirect: "manual" }), 6000);
    const res = await ask().catch(ask); // one hiccup is no reason to alarm
    if (res.status === 200 && (await res.text()) === "ok") return { ...base, status: "ok" };
    throw new Error(String(res.status));
  } catch (e) {
    return { ...base, status: "broken", problem: `Your app's address doesn't answer correctly, so new comments can't come in (${e instanceof Error ? e.message : e}).`, steps: ["Check vercel-status.com for an outage.", "Click “Check again” after a few minutes.", "Still broken? Open Claude Code in this project and say: “The webhook address doesn't answer, please fix it.”"] };
  }
}

async function queue(): Promise<Check> {
  const base = { id: "queue", name: "Handling of incoming comments and messages" };
  const { data } = await db().from("webhook_events").select("id, error").is("processed_at", null).lt("received_at", ago(10 * 60_000)).order("id", { ascending: false }).limit(100);
  if (!data?.length) return { ...base, status: "ok" };
  const why = data.find((r) => r.error)?.error;
  return { ...base, status: "broken", problem: `${data.length === 1 ? "1 comment or message" : `${data.length} comments or messages`} arrived but couldn't be handled.${why ? ` Reason: ${String(why).slice(0, 160)}` : ""}`, steps: ["First fix any other problem in this list.", "Then click “Try again”. The app handles them now."], fix: { label: "Try again", action: "retry" } };
}

async function failedRuns(): Promise<Check> {
  const base = { id: "runs", name: "Sending DMs" };
  const { data } = await db().from("runs").select("status, error").gte("started_at", ago(DAY)).order("started_at", { ascending: false }).limit(50);
  const failed = (data || []).filter((r) => r.status === "failed");
  if (!failed.length) return { ...base, status: "ok" };
  const latest = (data || []).slice(0, 3);
  const all = latest.every((r) => r.status === "failed");
  const why = failed[0].error ? ` Instagram's reason: ${String(failed[0].error).slice(0, 160)}` : "";
  return {
    ...base, status: all ? "broken" : "warn",
    problem: `${many(failed.length, "DM conversation")} failed in the last 24 hours${all ? ", including the most recent ones" : ". Newer ones went fine"}.${why}`,
    steps: all ? ["First fix any other problem in this list.", "If this is the only one: open Claude Code in this project and say: “The last DMs failed, please find out why.”"] : ["Usually nothing: this can happen when someone blocks DMs or deletes their comment."],
  };
}

async function automations(live: Automation[]): Promise<Check[]> {
  const out: Check[] = [];
  const perAuto = await Promise.all(live.map(async (a): Promise<Check[]> => {
    const found: Check[] = [];
    const fix = { label: "Open this automation", href: `/automations/${a.id}` };
    const p = flowProblems(a)[0];
    if (p) found.push({ id: `flow-${a.id}`, name: a.name, status: "broken", problem: `“${a.name}” is live but not complete. ${p.message}`, steps: [`Open the automation${p.step === null ? "" : ` and scroll to message ${p.step + 1}`}.`, "Fix it and click “Save”."], fix });
    const links = [...new Set(a.steps.filter((s) => buttonAction(s) === "link").map((s) => buttonLink(s, a)).filter((l): l is string => !!l))];
    const dead = await Promise.all(links.map((l) => limit(fetch(l, { cache: "no-store" }), 6000).then((r) => (void r.body?.cancel(), [404, 410].includes(r.status)), () => false)));
    if (dead.some(Boolean)) found.push({ id: `link-${a.id}`, name: a.name, status: "broken", problem: `The link in “${a.name}” no longer exists (page not found). People get the DM, but the button leads nowhere.`, steps: ["Open the automation and scroll to the message with the button.", "Replace the link under “Link to open” and click “Save”."], fix });
    return found;
  }));
  const problems = perAuto.flat();
  if (problems.length) out.push(...problems);
  else out.push({ id: "automations", name: live.length ? "Your live automations and their links" : "No automation is live yet", status: live.length ? "ok" : "skipped" });
  if (!emailEnabled() && live.some((a) => a.steps.some((s) => s.type === "ask_email") && a.steps.some((s) => s.type === "deliver" && s.send_email))) {
    out.push({ id: "email", name: "Sending emails", status: "warn", problem: "A live automation should also email the link, but email sending isn't set up. People still get the link in the DM, but no email.", steps: ["Open Claude Code in this project and say: “Help me set up Resend for the emails.”"] });
  }
  return out;
}
