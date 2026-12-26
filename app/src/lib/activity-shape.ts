import type { Automation } from "./types";

/** Everything the Overview can count per day, in the order people go through it. Which ones it shows is a choice (lib/overview-choice.ts). */
export const MEASURES = [
  { key: "views", label: "Views", one: "view", many: "views", type: null, about: "How often the reels with an automation were watched." },
  { key: "comments", label: "Comments", one: "comment", many: "comments", type: "comment_received", about: "All comments on reels with an automation, also without the word." },
  { key: "matches", label: "Matches", one: "match", many: "matches", type: "keyword_matched", about: "Comments and messages that set off an automation, usually because they had the right word." },
  { key: "taps", label: "Button taps", one: "button tap", many: "button taps", type: "opened", about: "People who tapped the button in the first DM, or replied to it." },
  { key: "follows", label: "Follows", one: "follow", many: "follows", type: "follow_confirmed", about: "People who passed the follow check." },
  { key: "emails", label: "Emails", one: "email", many: "emails", type: "email_collected", about: "People who left their email." },
  { key: "clicks", label: "Link clicks", one: "link click", many: "link clicks", type: "link_clicked", about: "People who opened the link in the DM." },
] as const;
export type Measure = (typeof MEASURES)[number]["key"];
export const STANDARD: Measure[] = ["comments", "matches", "emails"];
/** Makes something usable of whatever was saved or sent: known ones, in the right order, never none. */
export function cleanMeasures(raw: unknown): Measure[] {
  const list = MEASURES.map((m) => m.key).filter((k) => Array.isArray(raw) && raw.includes(k));
  return list.length ? list : STANDARD;
}

/** Per day; null = not known (views, see view-days.ts). */
export type PerDay = (number | null)[];
/** Only what happened: a measure that isn't there is zero. */
export type Counts = Partial<Record<Measure, PerDay>>;
export type Reel = { id: string; title: string; image: string | null; perDay: Counts };
/** An automation, or NONE for comments no automation answers. */
export type Source = { id: string; name: string; reels: Reel[] };
export type ActivityEvent = { type: string; created_at: string; automation_id: string | null; media_id: string | null; run_id?: string | null; contact_id?: string | null };

export const NONE = "none";
/** People who wrote in the inbox instead of under a reel. */
export const INBOX = "inbox";
/** The lines that get a colour of their own; the rest is one gray line together. */
export const LINES = 5;

type Known = Pick<Automation, "id" | "name" | "active" | "trigger_type" | "media_id"> & { created_at?: string };
const postsOf = (a: Known) => (a.media_id || "").split(",").map((id) => id.trim()).filter(Boolean);
const KEY_OF: Record<string, Measure> = Object.fromEntries(MEASURES.flatMap((m) => (m.type ? [[m.type, m.key]] : [])));

/**
 * Every event goes to exactly one reel of one automation, so the parts always add up to the total.
 * A match or email knows its automation. A comment doesn't (it is counted before the word is checked): it goes to the
 * automation that was running on its reel that day, and without one it isn't counted. The same for views, per reel.
 * After the first message everything counts once per conversation, like in the funnel.
 */
export function buildActivity(events: ActivityEvent[], automations: Known[], archived: Set<string>, days: string[], dayOf: (when: string) => string, post: (id: string) => { title: string; image: string | null }, views: Record<string, PerDay> = {}): Source[] {
  const at = new Map(days.map((d, i) => [d, i]));
  const byId = new Map(automations.map((a) => [a.id, a]));
  const dayAt = (when: string) => at.get(dayOf(when)) ?? (dayOf(when) < days[0] ? 0 : days.length);
  const live = automations.filter((a) => a.active && a.trigger_type === "comment" && !archived.has(a.id));

  // The first and last day each automation answered somebody on a reel.
  const answered = new Map<string, Map<string, [number, number]>>(); // reel -> automation -> days
  for (const e of events) {
    if (e.type !== "keyword_matched" || !e.media_id || !e.automation_id || !byId.has(e.automation_id)) continue;
    const of = answered.get(e.media_id) ?? new Map<string, [number, number]>();
    const [day, was] = [dayAt(e.created_at), of.get(e.automation_id)];
    answered.set(e.media_id, of.set(e.automation_id, [Math.min(day, was?.[0] ?? day), Math.max(day, was?.[1] ?? day)]));
  }
  const running = new Map<string, { id: string; from: number; to: number }[]>();
  /** The automations of a reel and the days they ran on it: a live one since it was made, one that is off until its last answer. */
  const runningOn = (reel: string) => {
    let list = running.get(reel);
    if (!list) {
      const did = answered.get(reel);
      const since = (a: Known) => ({ id: a.id, from: Math.min(a.created_at ? dayAt(a.created_at) : 0, did?.get(a.id)?.[0] ?? Infinity), to: days.length });
      const own = live.filter((a) => postsOf(a).includes(reel)).map(since);
      const before = [...(did ?? [])].map(([id, [from, to]]) => ({ id, from, to }));
      list = [...own, ...before, ...live.filter((a) => !postsOf(a).length).map(since)];
      running.set(reel, list);
    }
    return list;
  };

  const found = new Map<string, Map<string, Counts>>();
  const countsOf = (id: string, reel: string) => {
    const reels = found.get(id) ?? new Map<string, Counts>();
    const counts = reels.get(reel) ?? {};
    found.set(id, reels.set(reel, counts));
    return counts;
  };
  const had = new Set<string>();
  for (const e of events) {
    const [measure, day] = [KEY_OF[e.type], at.get(dayOf(e.created_at))];
    if (!measure || day === undefined) continue;
    const who = e.run_id || e.contact_id;
    if (measure !== "comments" && measure !== "matches" && who) {
      const once = `${measure} ${e.automation_id} ${who}`;
      if (had.has(once)) continue;
      had.add(once);
    }
    const reel = e.media_id || INBOX;
    const id = e.automation_id && byId.has(e.automation_id) ? e.automation_id : e.media_id ? runningOn(reel).find((r) => day >= r.from && day <= r.to)?.id ?? NONE : NONE;
    if (measure === "comments" && id === NONE) continue; // no automation was running there
    const perDay = (countsOf(id, reel)[measure] ??= days.map(() => 0));
    perDay[day] = perDay[day]! + 1;
  }
  for (const [reel, perDay] of Object.entries(views)) {
    const id = runningOn(reel)[0]?.id;
    if (id && add(perDay)) countsOf(id, reel).views = perDay;
  }
  return [...found].map(([id, reels]) => ({
    id,
    name: byId.get(id)?.name ?? "Deleted automation",
    reels: [...reels].map(([reel, perDay]) => ({ id: reel, ...(reel === INBOX ? { title: "Sent you a message", image: null } : post(reel)), perDay })),
  }));
}

/** The start of a caption: the first line, at most 7 words. */
export function shortTitle(caption: string | undefined, otherwise: string, words = 7) {
  const line = (caption || "").split("\n").map((l) => l.trim()).find(Boolean);
  if (!line) return otherwise;
  const all = line.split(/\s+/);
  return all.length > words ? `${all.slice(0, words).join(" ").replace(/[.,;:!?-]+$/, "")}…` : all.join(" ");
}

export const add = (n: PerDay) => n.reduce<number>((a, b) => a + (b ?? 0), 0);
/** Several lists of days added up into one; a day nobody knows stays null. */
export const together = (lists: PerDay[], length: number): PerDay =>
  Array.from({ length }, (_, d) => lists.reduce<number | null>((sum, l) => (l[d] === null ? sum : (sum ?? 0) + l[d]!), lists.length ? null : 0));

/** Whole percentages that always add up to 100. */
export function shares(values: number[]) {
  const all = add(values);
  if (!all) return values.map(() => 0);
  const exact = values.map((v) => (v / all) * 100);
  const out = exact.map(Math.floor);
  const left = 100 - add(out);
  exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => out[i]++);
  return out;
}

/**
 * Which line gets which colour (0 to LINES - 1; missing = gray). `ids`: the busiest first, never changing with the period, so a colour stays with its
 * automation. When some are switched off, the ones that stay keep their colour and the free colours go to the next ones.
 */
export function colorsFor(ids: string[], shown: (id: string) => boolean = () => true) {
  const out = new Map<string, number>();
  ids.slice(0, LINES).forEach((id, i) => { if (shown(id)) out.set(id, i); });
  const free = Array.from({ length: LINES }, (_, i) => i).filter((i) => ![...out.values()].includes(i));
  for (const id of ids.slice(LINES)) if (shown(id) && free.length) out.set(id, free.shift()!);
  return out;
}
