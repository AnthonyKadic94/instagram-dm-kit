import { lastDays } from "./days";
import type { FunnelSet } from "./funnel";
import { lastOf, type Funnel } from "./funnel-shape";
import type { IgMedia } from "./instagram";

/** What can be changed with Edit. reels empty = the three most viewed; rates null = the ones below. Rates are in %. */
export type ExampleSettings = { name: string; word: string; button: string; reels: string[]; rates: number[] | null };
export const EXAMPLE: ExampleSettings = { name: "Example guide", word: "AGENT", button: "Get the AI guide", reels: [], rates: null };
export const MOST_REELS = 6;

export const exampleWhen = (e: ExampleSettings) => `Someone comments “${e.word}”`;
export const exampleGets = (e: ExampleSettings) => `They get up to 3 DMs with the button “${e.button}”, and you ask for their email`;

/** Makes something usable of whatever was saved or sent. */
export function cleanExample(raw: unknown): ExampleSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown, most: number, otherwise: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, most) : otherwise);
  const rates = Array.isArray(r.rates) && r.rates.length === 4 ? r.rates.map(Number) : null;
  return {
    name: text(r.name, 60, EXAMPLE.name),
    word: text(r.word, 40, EXAMPLE.word),
    button: text(r.button, 20, EXAMPLE.button),
    reels: Array.isArray(r.reels) ? [...new Set(r.reels.filter((x): x is string => typeof x === "string" && /^\w{1,40}$/.test(x)))].slice(0, MOST_REELS) : [],
    rates: rates?.every((n) => n > 0 && n <= 100) ? rates : null,
  };
}

const LABELS = [["views", "Views"], ["start", "Commented the word"], ["opened", "Tapped the DM button"], ["email", "Left their email"], ["bought", "Bought through the link"]] as const;
// How many go on at each step, slightly different per reel: few viewers comment, most of them tap, then it drops off.
const RATES = [[0.00059, 0.85, 0.6, 0.05], [0.00052, 0.82, 0.57, 0.044], [0.00066, 0.87, 0.63, 0.056]];
const VIEWS = [1_240_000, 684_000, 312_400]; // only when Instagram gives no views

// When a reel takes off: [days ago, how strong, how many days it takes to fade].
const WAVES = [
  [[318, 0.35, 5], [246, 0.55, 6], [171, 0.8, 6], [118, 0.4, 5], [74, 0.72, 4], [47, 0.42, 3], [25, 1, 3], [14, 0.62, 2.4], [6, 0.34, 2]],
  [[290, 0.4, 5], [205, 0.75, 6], [96, 0.5, 5], [60, 0.8, 4], [20, 1, 2.6], [9, 0.5, 2]],
  [[334, 0.3, 5], [150, 0.7, 6], [83, 0.6, 4], [38, 0.5, 3], [16, 1, 3.4], [3, 0.55, 2]],
];

/** Spreads a total over the days like a reel going viral. The days always add up to the total. */
function spread(total: number, reel: number, days: number) {
  const weights = Array.from({ length: days }, (_, d) => {
    const waves = WAVES[reel % WAVES.length].reduce((sum, [ago, strong, fade]) => {
      const at = days - 1 - ago;
      return sum + strong * Math.exp(d < at ? (d - at) * 1.5 : (at - d) / fade);
    }, 0);
    return (0.02 + waves) * (1 + 0.12 * Math.sin(d * 2.4 + reel));
  });
  const whole = weights.reduce((a, b) => a + b, 0);
  let sum = 0;
  return weights.map((w) => { const was = Math.round((sum / whole) * total); sum += w; return Math.round((sum / whole) * total) - was; });
}

/**
 * An automation that doesn't exist, to show the app in a video. Your three most viewed reels (or the ones you chose), with their real covers and
 * views; everything after the views is made up. It is not in the automations table, so it can never answer anybody.
 */
export function exampleData(media: IgMedia[], views: Record<string, number> | null, e: ExampleSettings = EXAMPLE): FunnelSet {
  const reels = media.filter((m) => m.media_product_type === "REELS");
  const chosen = e.reels.flatMap((id) => media.find((m) => m.id === id) ?? []);
  const top = chosen.length ? chosen : [...(reels.length ? reels : media)].sort((a, b) => (views?.[b.id] ?? 0) - (views?.[a.id] ?? 0)).slice(0, 3);
  const count = Math.max(1, top.length);
  const values = Array.from({ length: count }, (_, i) => {
    const row = [(top[i] && views?.[top[i].id]) || VIEWS[i % VIEWS.length]];
    for (const r of e.rates ? e.rates.map((n) => n / 100) : RATES[i % RATES.length]) row.push(Math.round(row[row.length - 1] * r));
    return row;
  });
  const days = lastDays();
  const perDay = values.map((row, reel) => row.map((n) => spread(n, reel, days.length)));
  const together = LABELS.map((_, i) => days.map((_, d) => perDay.reduce((sum, reel) => sum + reel[i][d], 0)));
  const funnel = (key: string, row: number[], daily: number[][]): Funnel => ({
    key,
    stages: LABELS.map(([k, label], i) => ({ key: k, label, value: row[i], last: lastOf(daily[i]) })),
    daily: daily.map((perDay, i) => ({ key: LABELS[i][0], label: LABELS[i][1], perDay })),
  });
  const all = LABELS.map((_, i) => values.reduce((sum, row) => sum + row[i], 0));
  return {
    automations: [{ id: "example", name: e.name, active: true, comment: true, funnels: [funnel("", all, together), ...top.map((m, i) => funnel(m.id, values[i], perDay[i]))] }],
    posts: Object.fromEntries(top.map((m) => [m.id, { title: (m.caption || "").trim().split("\n")[0].trim() || "Reel", image: m.thumbnail_url || m.media_url || null, permalink: m.permalink ?? null }])),
    days,
  };
}
