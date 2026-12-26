"use client";

import { useEffect, useRef, useState } from "react";
import { PERIODS, type Daily, type Period } from "@/lib/funnel-shape";
import { DummyBadge } from "./funnel";

const HEIGHT = 210;
const TOP = 26; // room for the number at the highest point
const LEFT = 40;
const RIGHT = 12;
const full = (n: number) => n.toLocaleString("en");
const short = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const date = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

/** Round steps for the left side, whole numbers only: 0, 50, 100, 150. */
function steps(most: number) {
  const rough = Math.max(1, most / 3);
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((n) => n * ten).find((n) => n >= rough && Number.isInteger(n)) ?? ten * 10);
  return Array.from({ length: Math.max(1, Math.ceil(most / step)) + 1 }, (_, i) => i * step);
}

/** A smooth line that never goes above a peak or below zero (monotone cubic). */
function curve(p: [number, number][]) {
  const slope = p.slice(1).map((b, i) => (b[1] - p[i][1]) / (b[0] - p[i][0]));
  const lean = p.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined || b === undefined) return a ?? b ?? 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return p.slice(1).reduce((d, b, i) => {
    const a = p[i];
    const third = (b[0] - a[0]) / 3;
    return `${d}C${a[0] + third} ${a[1] + lean[i] * third} ${b[0] - third} ${b[1] - lean[i + 1] * third} ${b[0]} ${b[1]}`;
  }, `M${p[0][0]} ${p[0][1]}`);
}

/** Week and month: every day has a number below. Quarter: a date now and then. Year: the months, with a point per week. */
type Range = "month" | "quarter" | "year";
/** color: this row can be a line of its own in the chart, below the total. */
export type Row = { label: string; values: (number | null)[]; color?: string };
const sum = (list: (number | null)[]) => list.reduce<number | null>((all, n) => (n === null ? all : (all ?? 0) + n), null);

/** What happened per day: everything together, or the part chosen in the funnel. Follows the reel chosen there too. */
export function ActivityCard({ days: every, parts, reel, part, setPart, color, dummy, period, setPeriod }: { days: string[]; parts: Daily[]; reel: string; part: string | null; setPart: (key: string | null) => void; color: string | null; dummy?: boolean; period: Period; setPeriod: (p: Period) => void }) {
  const { days: count, label } = PERIODS.find((p) => p.key === period)!;
  const text = label.toLowerCase();
  const range: Range = period === "week" ? "month" : period;
  const size = range === "year" ? 7 : 1; // a year is shown per week, or it would be one big scribble
  const start = every.length - count;
  const starts = Array.from({ length: count / size }, (_, i) => start + i * size);
  const chosen = parts.filter((p) => (part ? p.key === part : p.key !== "views"));
  const rows: Row[] = chosen.map((p) => ({ label: p.label, values: starts.map((s) => sum(p.perDay.slice(s, s + size))) }));
  const totals = starts.map((_, i) => sum(rows.map((r) => r.values[i])));
  const all = sum(totals);
  const pill = "input !w-auto max-w-full truncate !rounded-full !py-2 !pl-4 !text-[14px] font-medium";
  const known = totals.findIndex((n) => n !== null);
  const since = known > 0 && !dummy ? date(every[starts[known]], { day: "numeric", month: "long" }) : null; // only views can start halfway
  return (
    <section className="card space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="card-title">{part ? chosen[0].label : "Actions"} <span className="whitespace-nowrap">per {size === 7 ? "week" : "day"}</span></h2>
          <p className="mt-0.5 text-[14px] text-muted">{all === null ? label : <><b className="num font-semibold text-ink">{full(all)}</b> {since ? `since ${since}` : `in the ${text}`}</>}</p>
        </div>
        <select aria-label="Time frame" className={`${pill} shrink-0`} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </div>
      <div className="flex items-center justify-between gap-3">
        <select aria-label="What to show" className={`${pill} min-w-0`} value={part ?? ""} onChange={(e) => setPart(e.target.value || null)}>
          <option value="">All actions</option>
          {parts.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        {dummy && <DummyBadge />}
      </div>
      {all ? <Chart key={`${reel} ${part} ${period}`} range={range} days={starts.map((s) => every[s])} rows={rows} totals={totals} color={color} />
        : <p className="inset p-4 text-[14px] text-muted">{all === null ? "Instagram only tells the total views, not the views per day. The app now writes the total down every night, so this fills up from tomorrow." : since ? "No new views counted yet. The app writes the total down every night." : `Nothing happened in the ${text}.`}</p>}
      {since && all ? <p className="text-[12px] leading-snug text-muted">Instagram only tells the total. The app writes it down every night, so views per {size === 7 ? "week" : "day"} start on {since}.</p> : null}
    </section>
  );
}

export function Chart({ range, days, rows, totals: given, color, unit: named, split = false }: { range: Range; /** First day of each point. */ days: string[]; rows: Row[]; totals: (number | null)[]; color: string | null; /** What is counted: one, several. The colour is then used as it is. */ unit?: [string, string]; /** Show the rows that have a colour as lines. */ split?: boolean }) {
  const own = rows.filter((r) => r.color);
  const listed = own.length ? split : rows.length > 1; // the rows are in the box with numbers too
  const from = given.findIndex((n) => n !== null); // the line starts where something is known
  const totals = given.map((n) => n ?? 0);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(false);
  const [on, setOn] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current!;
    const size = new ResizeObserver(() => setWidth(el.clientWidth));
    size.observe(el);
    const look = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); look.disconnect(); } }, { threshold: 0.35 });
    look.observe(el);
    return () => { size.disconnect(); look.disconnect(); };
  }, []);

  const ticks = steps(Math.max(...totals));
  const top = ticks[ticks.length - 1];
  const last = days.length - 1;
  const gap = Math.max(1, width - LEFT - RIGHT) / last;
  const x = (d: number) => LEFT + d * gap;
  const y = (n: number) => TOP + (1 - n / top) * (HEIGHT - TOP);
  const points = totals.map((n, d) => [x(d), y(n)] as [number, number]).slice(from);
  const line = points.length > 1 ? curve(points) : `M${x(last) - 0.01} ${y(totals[last])}h0.01`;
  const peak = totals.indexOf(Math.max(...totals));
  // Month: a number every other day, with the month below. Quarter: a date now and then. Year: the months.
  const every = (range === "month" ? (days.length < 10 ? [1, 2] : [2, 3, 5]) : [7, 14, 21]).find((n) => n * gap >= (range === "month" ? 18 : 50)) ?? 28;
  const begins = days.map((_, d) => d).filter((d) => d && days[d].slice(0, 7) !== days[d - 1].slice(0, 7));
  const labels = range === "year" ? begins.filter((_, i) => (begins.length - 1 - i) % (gap * 4.3 >= 32 ? 1 : 2) === 0) : days.map((_, d) => d).filter((d) => (last - d) % every === 0 && (range === "month" || d * gap >= 8));
  const months = range !== "month" ? [] : labels.filter((d, i) => i === 0 || days[d].slice(0, 7) !== days[labels[i - 1]].slice(0, 7)).filter((d, i, list) => !(i === 0 && list[1] !== undefined && x(list[1]) - x(d) < 34));
  const label = (d: number) => (range === "month" ? Number(days[d].slice(8)) : date(days[d], range === "year" ? { month: "short" } : { day: "numeric", month: "short" }));
  const end = (d: number) => new Date(Date.parse(`${days[d]}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  const say = (d: number) => (range === "year" ? `${date(days[d], { day: "numeric", month: "short" })} – ${date(end(d), { day: "numeric", month: "short", year: "numeric" })}` : d === last ? "Today" : date(days[d], { weekday: "short", day: "numeric", month: "short" }));
  const wide = listed ? (own.length ? 214 : 196) : range === "year" ? 168 : 124;
  const unit = (n: number) => (named ? named[n === 1 ? 0 : 1] : rows.length > 1 ? (n === 1 ? "action" : "actions") : "");
  const point = (e: React.PointerEvent) => setOn(Math.min(last, Math.max(from, Math.round((e.clientX - box.current!.getBoundingClientRect().left - LEFT) / gap))));
  const key = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: (on ?? last + 1) - 1, ArrowRight: (on ?? peak - 1) + 1, Home: from, End: last }[e.key];
    if (e.key === "Escape") setOn(null);
    if (to === undefined) return;
    e.preventDefault();
    setOn(Math.min(last, Math.max(from, to)));
  };

  return (
    <div ref={box} data-chart={seen && width ? "on" : "off"} className={`relative select-none ${color ? "" : "text-live"}`} style={{ height: HEIGHT + (range === "month" ? 42 : 24), color: named && color ? color : color ? `color-mix(in oklab, ${color} 74%, var(--ink))` : undefined }}>
      {width > 0 && (
        <>
          <svg aria-hidden width={width} height={HEIGHT + 24} className="absolute inset-0 overflow-visible">
            {ticks.map((n) => (
              <g key={n}>
                <line x1={LEFT} x2={width - RIGHT} y1={y(n)} y2={y(n)} className={n ? "stroke-line" : "stroke-ink/20"} />
                <text x={LEFT - 10} y={y(n) + 4} textAnchor="end" className="num fill-muted text-[11px]">{short(n)}</text>
              </g>
            ))}
            {labels.map((d) => <text key={d} x={x(d)} y={HEIGHT + 19} textAnchor="middle" className={`num text-[11px] ${d === last && range === "month" ? "fill-ink font-semibold" : "fill-muted"}`}>{label(d)}</text>)}
            {months.map((d) => <text key={d} x={x(d) - 7} y={HEIGHT + 36} className="fill-muted text-[11px] font-medium">{date(days[d], { month: "short" })}</text>)}
          </svg>
          <div className="chart-run absolute inset-0">
            <svg aria-hidden width={width} height={HEIGHT + 2} className="overflow-visible">
              <defs><linearGradient id="activity" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.32" /><stop offset="1" stopColor="currentColor" stopOpacity="0.02" /></linearGradient></defs>
              <path d={`${line}L${x(last)} ${HEIGHT}L${x(from)} ${HEIGHT}Z`} fill="url(#activity)" />
              {own.length > 0 && points.length > 1 && (
                <g className={`transition-opacity duration-500 ease-in-out motion-reduce:transition-none ${split ? "" : "opacity-0"}`}>
                  {own.map((r, i) => <path key={i} d={curve(r.values.map((n, d) => [x(d), y(n ?? 0)] as [number, number]).slice(from))} fill="none" stroke={r.color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />)}
                </g>
              )}
              <path d={line} fill="none" stroke="currentColor" strokeWidth={own.length && split ? 3 : 2.25} strokeLinejoin="round" strokeLinecap="round" />
              {on === null && (
                <>
                  <circle cx={x(peak)} cy={y(totals[peak])} r="4.5" fill="currentColor" className="stroke-edge" strokeWidth="2" />
                  <text x={Math.min(Math.max(x(peak), LEFT + 18), width - RIGHT - 18)} y={y(totals[peak]) - 11} textAnchor="middle" className="num fill-ink text-[12px] font-semibold">{short(totals[peak])}</text>
                </>
              )}
            </svg>
          </div>
          {on !== null && (
            <>
              <svg aria-hidden width={width} height={HEIGHT} className="absolute inset-0 overflow-visible">
                <line x1={x(on)} x2={x(on)} y1={TOP - 8} y2={HEIGHT} className="stroke-ink/25" />
                <circle cx={x(on)} cy={y(totals[on])} r="5" fill="currentColor" className="stroke-edge" strokeWidth="2" />
              </svg>
              <div className="pointer-events-none absolute top-0 z-10 rounded-2xl bg-solid p-3 text-[12px] text-ink shadow-[0_10px_34px_rgba(20,21,23,0.2)] ring-1 ring-ink/10" style={{ width: wide, left: x(on) + 14 + wide <= width ? x(on) + 14 : Math.max(0, x(on) - 14 - wide) }}>
                <p className="text-muted">{say(on)}</p>
                <p className="mt-0.5 text-[17px] font-bold leading-tight"><span className="num">{full(totals[on])}</span> <span className="text-[12px] font-medium text-muted">{unit(totals[on])}</span></p>
                {listed && (
                  <ul className="mt-2 space-y-1 border-t border-line pt-2">
                    {(own.length ? [...rows].sort((a, b) => (b.values[on] ?? 0) - (a.values[on] ?? 0)) : rows).map((r, i) => <li key={i} className="flex items-center gap-2">{r.color && <i aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />}<span className="min-w-0 flex-1 truncate text-muted">{r.label}</span><span className="num font-semibold">{full(r.values[on] ?? 0)}</span></li>)}
                  </ul>
                )}
              </div>
            </>
          )}
          <div
            tabIndex={0}
            role="slider"
            aria-label="Chart. Use the arrow keys to go through the days."
            aria-valuemin={from}
            aria-valuemax={last}
            aria-valuenow={on ?? peak}
            aria-valuetext={`${say(on ?? peak)}: ${full(totals[on ?? peak])} ${unit(totals[on ?? peak])}${on === null ? ", the most" : ""}`}
            className="absolute inset-0 cursor-crosshair touch-pan-y rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={() => setOn(null)}
            onPointerCancel={() => setOn(null)}
            onKeyDown={key}
            onBlur={() => setOn(null)}
          />
        </>
      )}
    </div>
  );
}
