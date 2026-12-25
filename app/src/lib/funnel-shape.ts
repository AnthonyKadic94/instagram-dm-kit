import { dayOf } from "./days";
import { addDays } from "./view-days";
import { buttonAction, mediaIds, opensWithLink, type Automation } from "./types";

export type FunnelEvent = { type: string; media_id: string | null; run_id: string | null; contact_id: string | null; created_at?: string };
export type Stage = { key: string; label: string; /** null = Instagram doesn't tell */ value: number | null };
/** key "" = everything together, otherwise one post. */
export type Funnel = { key: string; stages: Stage[]; /** The same stages, counted per day (see `days` of the set). */ daily: Daily[] };
/** null = not known for that day (views, see view-days.ts) */
export type Daily = { key: string; label: string; perDay: (number | null)[] };

type Def = { key: string; label: string; types: string[] };

/** The steps people go through in this automation, from top to bottom. */
export function funnelStages(a: Pick<Automation, "trigger_type" | "steps" | "match_mode">): Def[] {
  const any = a.match_mode === "any";
  const out: Def[] = [
    a.trigger_type === "comment" ? { key: "start", label: any ? "Commented" : "Commented the word", types: ["keyword_matched"] }
      : a.trigger_type === "story_reply" ? { key: "start", label: "Replied to your story", types: ["keyword_matched"] }
      : a.trigger_type === "ref_link" ? { key: "start", label: "Opened your link", types: ["keyword_matched"] }
      : { key: "start", label: any ? "Sent you a DM" : "Sent you the word", types: ["keyword_matched"] },
  ];
  if (a.trigger_type === "comment") {
    const first = a.steps[0];
    const action = first ? buttonAction(first) : "none";
    if (opensWithLink(a)) out.push({ key: "link", label: "Clicked the link in the DM", types: ["link_clicked"] });
    else out.push({ key: "opened", label: action === "none" ? "Replied to the DM" : "Tapped the DM button", types: ["opened"] });
  }
  for (const [i, s] of a.steps.entries()) {
    if (s.type === "follow_gate") out.push({ key: "follow", label: "Follows you", types: ["follow_confirmed"] });
    if (s.type === "ask_email") out.push({ key: "email", label: "Left their email", types: ["email_collected"] });
    if (s.type === "newsletter_optin") out.push({ key: "newsletter", label: "Said yes to your emails", types: ["newsletter_optin"] });
    if (buttonAction(s) === "link" && !(i === 0 && a.trigger_type === "comment")) out.push({ key: "link", label: "Clicked the link", types: ["link_clicked"] });
  }
  return out.filter((d, i) => out.findIndex((x) => x.key === d.key) === i);
}

/**
 * One funnel for all posts together and one per post. After the first message everything is counted once per
 * conversation, so somebody who taps the same button three times counts once.
 */
export function buildFunnels(a: Pick<Automation, "trigger_type" | "steps" | "match_mode" | "media_id">, events: FunnelEvent[], views: Record<string, number> | null, allPosts: string[], days: string[] = [], viewDays: Record<string, (number | null)[]> = {}): Funnel[] {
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
    const counted = stages.map((d) => {
      const perDay = days.map(() => 0);
      const had = new Set<string>();
      let value = 0;
      for (const e of mine) {
        if (!d.types.includes(e.type)) continue;
        const who = e.run_id || e.contact_id;
        if (d.key !== "start" && who) { if (had.has(who)) continue; had.add(who); }
        value++;
        const at = e.created_at ? Date.parse(e.created_at) : 0;
        const i = at > from ? place.get(dayOf(at)) : undefined;
        if (i !== undefined) perDay[i]++;
      }
      return { key: d.key, label: d.label, value, perDay };
    });
    return {
      key,
      stages: [
        ...(comment ? [{ key: "views", label: "Views", value: known.length ? known.reduce((x, y) => x + y, 0) : null }] : []),
        ...counted.map(({ key, label, value }) => ({ key, label, value })),
      ],
      daily: [
        ...(comment ? [{ key: "views", label: "Views", perDay: addDays(viewed.flatMap((id) => (viewDays[id] ? [viewDays[id]] : [])), days.length) }] : []),
        ...counted.map(({ key, label, perDay }) => ({ key, label, perDay })),
      ],
    };
  };
  return [make("", fixed.length ? posts : [...new Set([...allPosts, ...seen])]), ...posts.map((id) => make(id, [id]))];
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
