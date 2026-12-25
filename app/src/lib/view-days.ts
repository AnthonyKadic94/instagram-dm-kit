/**
 * Instagram only tells how many views a post has in total, never per day. So /api/cron writes the totals down once a
 * night (`views_day` in events), and the difference between two nights is what a day brought.
 */
export type ViewsNight = { day: string; views: Record<string, number> };

const num = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** Per post and per day; null = before the app started writing it down. */
export function viewsPerDay(nights: ViewsNight[], live: Record<string, number> | null, posted: Record<string, string>, days: string[]): Record<string, (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  if (!days.length || !nights.length) return out;
  const first = num(days[0]);
  const began = Math.min(...nights.map((n) => num(n.day)));
  for (const id of new Set([...nights.flatMap((n) => Object.keys(n.views)), ...Object.keys(live || {})])) {
    // Total at the start of each known day; what the post has now is the total at the end of today.
    const known = new Map(nights.flatMap((n) => (typeof n.views[id] === "number" ? [[num(n.day), n.views[id]] as const] : [])));
    if (posted[id] && num(posted[id]) >= began) known.set(num(posted[id]), 0); // came online later: started at zero
    if (typeof live?.[id] === "number") known.set(num(days[days.length - 1]) + 1, live[id]);
    const list = [...known].sort((x, y) => x[0] - y[0]);
    const row: (number | null)[] = days.map(() => null);
    for (let i = 1; i < list.length; i++) {
      const [from, a] = list[i - 1];
      const [to, b] = list[i];
      const more = Math.max(0, b - a);
      const n = to - from; // more than 1 when a night was missed: shared out evenly
      for (let k = 0; k < n; k++) if (from + k >= first && from + k - first < row.length) row[from + k - first] = Math.round((more * (k + 1)) / n) - Math.round((more * k) / n);
    }
    out[id] = row;
  }
  return out;
}

/** Adds rows up per day; a day nobody knows stays null. */
export const addDays = (rows: (number | null)[][], length: number) =>
  Array.from({ length }, (_, d) => rows.reduce<number | null>((sum, r) => (r[d] === null ? sum : (sum ?? 0) + r[d]!), null));
