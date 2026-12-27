import { dayOf } from "./days";
import { addDays } from "./view-days";
import { buttonAction, choices, hasLink, mediaIds, nextNumber, opensWithLink, splits, stepsAfter, waitsForTap, type Automation, type Trigger } from "./types";

export type FunnelEvent = { type: string; media_id: string | null; run_id: string | null; contact_id: string | null; created_at?: string; /** next_tapped: which button (nextNumber). */ tap?: number | null; /** follow_confirmed: they followed before the app asked. */ already?: boolean | null };
export type Stage = { key: string; label: string; /** null = Instagram doesn't tell */ value: number | null; /** The same for each of PERIODS; null = not known for all of those days. */ last?: (number | null)[]; /** Follow check: how many of `value` followed before the app asked. */ already?: number; lastAlready?: number[] };
/** What the time filter can choose, in days back from today. "" is everything since the start. */
export const PERIODS = [{ key: "week", label: "Last 7 days", days: 7 }, { key: "month", label: "Last 30 days", days: 30 }, { key: "quarter", label: "Last 3 months", days: 91 }, { key: "year", label: "Last 12 months", days: 364 }] as const;
export type Period = (typeof PERIODS)[number]["key"];
/** The funnel of one period; "" = since the start. */
export const during = (stages: Stage[], period: Period | ""): Stage[] => {
  if (!period) return stages;
  const at = PERIODS.findIndex((p) => p.key === period);
  return stages.map((s) => ({ ...s, value: s.last?.[at] ?? null, ...(s.already === undefined ? {} : { already: s.lastAlready?.[at] ?? 0 }) }));
};
/** Adds up the last days for each period; one unknown day makes the period unknown. */
export const lastOf = (perDay: (number | null)[]) => PERIODS.map(({ days }) => (perDay.length < days ? null : perDay.slice(-days).reduce<number | null>((sum, n) => (sum === null || n === null ? null : sum + n), 0)));
/** key "" = everything together, otherwise one post. */
export type Funnel = { key: string; stages: Stage[]; /** The same stages, counted per day (see `days` of the set). */ daily: Daily[] };
/** null = not known for that day (views, see view-days.ts) */
export type Daily = { key: string; label: string; perDay: (number | null)[] };

type Def = { key: string; label: string; types: string[]; /** Only this "next" button (nextNumber). */ tap?: number; /** "opened" only counts once they passed the follow check: before that it was the button of the check. */ followed?: boolean };

/** The steps people go through in this automation, from top to bottom. */
export function funnelStages(a: Pick<Automation, "trigger_type" | "steps" | "match_mode"> & { also?: Trigger[] }): Def[] {
  const any = a.match_mode === "any";
  const out: Def[] = [
    a.also?.length ? { key: "start", label: any ? "Wrote to you" : "Sent the word", types: ["keyword_matched"] }
      : a.trigger_type === "comment" ? { key: "start", label: any ? "Commented" : "Commented the word", types: ["keyword_matched"] }
      : a.trigger_type === "story_reply" ? { key: "start", label: "Replied to your story", types: ["keyword_matched"] }
      : a.trigger_type === "ref_link" ? { key: "start", label: "Opened your link", types: ["keyword_matched"] }
      : { key: "start", label: any ? "Sent you a DM" : "Sent you the word", types: ["keyword_matched"] },
  ];
  const checksFirst = a.steps[0]?.type === "follow_gate";
  if (a.trigger_type === "comment" && !checksFirst) {
    const first = a.steps[0];
    const action = first ? buttonAction(first) : "none";
    if (opensWithLink(a)) out.push({ key: "link", label: "Clicked the link in the DM", types: ["link_clicked"] });
    else out.push({ key: "opened", label: first && !["opening_dm", "message"].includes(first.type) ? "Answered the DM" : action === "none" ? "Replied to the DM" : "Tapped the DM button", types: ["opened"] });
  }
  for (const [i, s] of a.steps.entries()) {
    const next = waitsForTap(a.steps, i) && stepsAfter(a.steps, i).length > 0;
    if (s.in && next) continue; // only some people get this message, so it is no step of the whole funnel
    if (next && s.type === "opening_dm" && checksFirst && a.trigger_type === "comment") out.push({ key: "opened", label: "Tapped the DM button", types: ["opened", "next_tapped"], tap: 0, followed: true });
    if (next && s.type === "message") {
      const tap = nextNumber(a.steps, i);
      out.push({ key: `next${tap}`, label: splits(s) ? "Chose a button" : `Tapped “${choices(s).find((c) => c.action === "next")?.label || "Next"}”`, types: ["next_tapped"], tap });
    }
    if (s.type === "follow_gate") out.push({ key: "follow", label: "Follows you", types: ["follow_confirmed"] });
    if (s.type === "ask_email") out.push({ key: "email", label: "Left their email", types: ["email_collected"] });
    if (s.type === "newsletter_optin") out.push({ key: "newsletter", label: "Said yes to your emails", types: ["newsletter_optin"] });
    if (hasLink(s) && !(i === 0 && !waitsForTap(a.steps, 0) && a.trigger_type === "comment")) out.push({ key: "link", label: "Clicked the link", types: ["link_clicked"] });
  }
  return out.filter((d, i) => out.findIndex((x) => x.key === d.key) === i);
}

/**
 * One funnel for all posts together and one per post. After the first message everything is counted once per
 * conversation, so somebody who taps the same button three times counts once.
 */
export function buildFunnels(a: Pick<Automation, "trigger_type" | "steps" | "match_mode" | "media_id"> & { also?: Trigger[] }, events: FunnelEvent[], views: Record<string, number> | null, allPosts: string[], days: string[] = [], viewDays: Record<string, (number | null)[]> = {}, posted: Record<string, string> = {}): Funnel[] {
  const place = new Map(days.map((d, i) => [d, i]));
  const from = days.length ? Date.parse(days[0]) - 86_400_000 : Infinity; // a day early: time zones
  const stages = funnelStages(a);
  const comment = a.trigger_type === "comment";
  const fixed = mediaIds(a);
  const seen = [...new Set(events.flatMap((e) => (e.media_id ? [e.media_id] : [])))];
  // "Any post": only posts where something happened can be chosen, but all views count.
  const posts = comment ? [...new Set([...fixed, ...seen])] : [];
  const make = (key: string, viewed: string[]): Funnel => {
    const mine = key ? events.filter((e) => e.media_id === key) : events;
    const known = viewed.flatMap((id) => (views && typeof views[id] === "number" ? [views[id]] : []));
    // Views of a period: a post that came online in it brings all its views, an older one the days that were written down.
    const lately = PERIODS.map(({ days: n }, i) => viewed.filter((id) => typeof views?.[id] === "number").reduce<number | null>((sum, id) => {
      const more = days.length >= n && posted[id] >= days[days.length - n] ? views![id] : lastOf(viewDays[id] || [])[i];
      return sum === null || more === null ? null : sum + more;
    }, known.length ? 0 : null));
    const counted = stages.map((d, at) => {
      // Who did something further on also tapped this button, also before the app wrote these taps down.
      const later = d.tap === undefined ? [] : stages.slice(at + 1).filter((s) => s.tap === undefined).flatMap((s) => s.types);
      const follows = new Set<string | null>();
      const counts = (e: FunnelEvent, who: string | null) => {
        if (d.tap === undefined) return d.types.includes(e.type);
        if (e.type === "follow_confirmed") follows.add(who);
        if (e.type === "next_tapped") return (e.tap ?? -1) >= d.tap;
        if (e.type === "opened") return !!d.followed && follows.has(who);
        return later.includes(e.type);
      };
      const perDay = days.map(() => 0);
      const oldPerDay = days.map(() => 0);
      let already = 0;
      const had = new Set<string>();
      let value = 0;
      for (const e of mine) {
        const who = e.run_id || e.contact_id;
        if (!counts(e, who)) continue;
        if (d.key !== "start" && who) { if (had.has(who)) continue; had.add(who); }
        value++;
        const at = e.created_at ? Date.parse(e.created_at) : 0;
        const i = at > from ? place.get(dayOf(at)) : undefined;
        if (i !== undefined) perDay[i]++;
        if (d.key !== "follow" || !e.already) continue;
        already++;
        if (i !== undefined) oldPerDay[i]++;
      }
      return { key: d.key, label: d.label, value, perDay, ...(d.key === "follow" ? { already, lastAlready: lastOf(oldPerDay).map((n) => n ?? 0) } : {}) };
    });
    return {
      key,
      stages: [
        ...(comment ? [{ key: "views", label: "Views", value: known.length ? known.reduce((x, y) => x + y, 0) : null, last: lately }] : []),
        ...counted.map(({ perDay, ...s }) => ({ ...s, last: lastOf(perDay) })),
      ],
      daily: [
        ...(comment ? [{ key: "views", label: "Views", perDay: addDays(viewed.flatMap((id) => (viewDays[id] ? [viewDays[id]] : [])), days.length) }] : []),
        ...counted.map(({ key, label, perDay }) => ({ key, label, perDay })),
      ],
    };
  };
  return [make("", comment && a.media_id ? posts : [...new Set([...allPosts, ...seen])]), ...posts.map((id) => make(id, [id]))];
}

const GENERAL: Record<string, string> = { start: "Commented", opened: "Answered the DM", link: "Clicked the link" };

/** Adds up funnels of different automations. Only the steps that all of them have, in the same order, can be compared. */
function merge(key: string, list: Funnel[], views: Stage | undefined): Funnel {
  if (list.length === 1) return list[0];
  const at = list.map(() => -1);
  const stages: Stage[] = [];
  for (const { key: k, label } of list[0].stages) {
    const places = list.map((f) => f.stages.findIndex((s) => s.key === k));
    if (places.some((p, i) => p <= at[i])) continue;
    const all = list.map((f, i) => f.stages[places[i]]);
    const same = all.every((s) => s.label === label);
    if (!same && !GENERAL[k]) continue; // two different buttons
    places.forEach((p, i) => { at[i] = p; });
    if (k === "views") { if (views) stages.push(views); continue; }
    stages.push({ key: k, label: same ? label : k === "start" && !all.every((s) => s.label.startsWith("Commented")) ? "Wrote to you" : GENERAL[k], value: all.reduce((n, s) => n + (s.value ?? 0), 0), last: PERIODS.map((_, p) => all.reduce((n, s) => n + (s.last?.[p] ?? 0), 0)),
      ...(k === "follow" ? { already: all.reduce((n, s) => n + (s.already ?? 0), 0), lastAlready: PERIODS.map((_, p) => all.reduce((n, s) => n + (s.lastAlready?.[p] ?? 0), 0)) } : {}) });
  }
  return { key, stages, daily: [] };
}

/**
 * All automations as one, for the Overview. When some work on comments, only those: the others have no reel and no views.
 * A reel with two automations (an older one that is off, for example) still counts its views once.
 */
export function together<T extends { funnels: Funnel[]; comment: boolean; anyPost?: boolean }>(automations: T[]): { funnels: Funnel[]; comment: boolean } {
  const comment = automations.some((a) => a.comment);
  const onReels = automations.filter((a) => a.comment);
  // A draft that never had a reel has nothing to add up, and its steps would only hide steps the others share.
  const started = onReels.filter((a) => a.anyPost || a.funnels.length > 1);
  const list = started.length ? started : comment ? onReels : automations;
  const viewsOf = (f?: Funnel) => f?.stages.find((s) => s.key === "views");
  const byReel = new Map<string, Funnel[]>();
  for (const f of list.flatMap((a) => a.funnels)) if (f.key) byReel.set(f.key, [...(byReel.get(f.key) ?? []), f]);
  const every = list.find((a) => a.anyPost); // its views are already those of all posts
  const known = [...byReel.values()].flatMap((f) => viewsOf(f[0]) ?? []).filter((s) => s.value !== null);
  const views = every ? viewsOf(every.funnels[0]) : {
    key: "views", label: "Views", value: known.length ? known.reduce((n, s) => n + s.value!, 0) : null,
    last: PERIODS.map((_, p) => known.reduce<number | null>((n, s) => (n === null || s.last?.[p] == null ? null : n + s.last[p]!), known.length ? 0 : null)),
  };
  return { comment, funnels: [merge("", list.map((a) => a.funnels[0]), views), ...[...byReel].map(([key, f]) => merge(key, f, viewsOf(f[0])))] };
}

const ABOUT_START: Record<string, string> = {
  "Commented the word": "Comments with your keyword that started the automation.",
  Commented: "Comments that started the automation.",
  "Replied to your story": "Story replies that started the automation.",
  "Opened your link": "Times someone started the automation through your DM link.",
  "Sent you the word": "DMs with your keyword that started the automation.",
  "Sent you a DM": "DMs that started the automation.",
};
const ABOUT: Record<string, string> = {
  opened: "People who tapped a button in your first DM, or replied to it.",
  email: "People who gave you their email address in this chat.",
  newsletter: "People who agreed to get emails from you.",
  link: "People who opened the link in your DM.",
  bought: "People who bought something through your link.",
};

/** What the number of a stage means, in one sentence. The stage comes from during(), so its numbers belong to the chosen period. */
export function aboutStage(s: Stage, period: Period | "" = ""): string {
  if (s.key === "views") return s.value === null ? "Instagram gives no views for this." : period ? "How often this was viewed in this period." : "How often this was viewed since it was posted.";
  if (s.key === "start") return ABOUT_START[s.label] ?? "Comments and messages that started the automation.";
  if (s.key === "follow") {
    if (!s.value || s.already === undefined) return "People who follow you: they already did, or they did after the app asked.";
    const asked = s.value - s.already;
    if (!asked) return s.value === 1 ? "This person already followed you." : `All ${s.value.toLocaleString("en")} already followed you.`;
    if (!s.already) return s.value === 1 ? "This person followed you after the app asked." : `All ${s.value.toLocaleString("en")} followed you after the app asked.`;
    return `${s.already.toLocaleString("en")} already followed you, ${asked.toLocaleString("en")} followed after the app asked.`;
  }
  if (s.key.startsWith("next")) return s.label === "Chose a button" ? "People who tapped one of the buttons in your DM." : `People who tapped ${s.label.replace(/^Tapped /, "")} in your DM.`;
  return ABOUT[s.key] ?? "";
}

/** "0.42%", "3.1%", "48%"; "–" when there is nothing to compare. More than everyone (an earlier step was skipped) shows as 100%+. */
export function rate(from: number | null, to: number | null) {
  if (!from || to === null) return "–";
  const p = (to / from) * 100;
  if (p > 100) return "100%+";
  if (p === 0 || p === 100) return `${p}%`;
  if (p < 0.01) return "<0.01%";
  return `${p < 1 ? p.toFixed(2) : p < 10 ? p.toFixed(1) : Math.round(p)}%`;
}
