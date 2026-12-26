"use client";

import { useId, useState } from "react";
import { add, colorsFor, INBOX, MEASURES, shares, together, type Measure, type PerDay, type Source } from "@/lib/activity-shape";
import { PERIODS, type Period } from "@/lib/funnel-shape";
import { Chart, type Row } from "./activity";
import { stageColor } from "./funnel-ribbon";
import { GEAR } from "./gear";
import { MeasureList, useMeasures } from "./measure-choice";
import { Segmented } from "./segmented";

const CHOICES = [{ id: "week", label: "7 days" }, { id: "month", label: "30 days" }, { id: "quarter", label: "3 months" }] as const;
// Fixed heights, so every row knows its place and can slide there.
const ROW = 60;
const REEL = 72;
const SLIDE = "duration-500 ease-in-out motion-reduce:transition-none";
const paint = (i: number | undefined) => (i === undefined ? "var(--line-rest)" : `var(--line-${i + 1})`);

/** One line in the chart and one row below it. */
type Part = { id: string; name: string; perDay: PerDay; count: number; color: string };

function Beak({ className }: { className: string }) {
  return <svg aria-hidden viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>;
}

/** Big numbers are short on a phone: 973K. */
function Amount({ n }: { n: number | null }) {
  if (n === null) return <>–</>;
  if (n < 100_000) return <>{n.toLocaleString("en")}</>;
  return <><span className="md:hidden">{new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 }).format(n)}</span><span className="max-md:hidden">{n.toLocaleString("en")}</span></>;
}

function Unfold({ open, id, children }: { open: boolean; id?: string; children: React.ReactNode }) {
  return (
    <div id={id} inert={!open} className={`grid transition-[grid-template-rows,opacity] ${SLIDE} ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"}`}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

/** Name, bar, number and share: the same for an automation and a reel. A full bar is everything together (all), so the bars add up to one. */
function Numbers({ part, most, all, share, lines = "block truncate" }: { part: Part; most: number; all: number; share: number; lines?: string }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className={`text-[14px] font-medium leading-[1.25] ${lines}`}>{part.name}</span>
        <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-off"><i className={`block h-full rounded-full transition-[width] ${SLIDE}`} style={{ width: `${all ? (part.count / all) * 100 : 0}%`, background: part.color }} /></span>
      </span>
      <b className="num text-right text-[15px] font-semibold" style={{ minWidth: `${Math.max(4, most.toLocaleString("en").length) * 0.62}em` }}>{part.count.toLocaleString("en")}</b>
      <span className="num w-9 text-right text-[13px] text-muted">{share}%</span>
    </>
  );
}

/** Overview: what happened per day, and where it comes from: all automations, one of them, or one of its reels. */
export function OverviewActivity({ days: every, sources, saved }: { days: string[]; sources: Source[]; /** What to show. */ saved: Measure[] }) {
  const [chosen, choose] = useMeasures(saved);
  const [picked, setMeasure] = useState<Measure | null>(null);
  const measures = MEASURES.filter((m) => chosen.includes(m.key));
  const spot = Math.max(0, measures.findIndex((m) => m.key === picked));
  const { key: measure, one, many } = measures[spot];
  const [period, setPeriod] = useState<Period>("month");
  const [off, setOff] = useState<string[]>([]);
  const [panel, setPanel] = useState<"filters" | "gear" | null>(null);
  const filters = panel === "filters";
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<string | null>(null); // the automation we are in
  const [reel, setReel] = useState<string | null>(null);
  const [inside, setInside] = useState<string | null>(null); // whose reels are drawn: stays while they slide away
  const [listId, filterId, gearId] = [useId(), useId(), useId()];

  const { days: length, label } = PERIODS.find((p) => p.key === period)!;
  const days = every.slice(-length);
  const cut = (n: PerDay) => n.slice(-length);
  const of = (list: Source["reels"], m: Measure) => list.flatMap((r) => (r.perDay[m] ? [r.perDay[m]] : []));
  // Views are left out: they would decide everything, and the colours are about who reacts.
  const busy = (reels: Source["reels"]) => add(MEASURES.flatMap((m) => (m.key === "views" ? [] : of(reels, m.key).map(add))));
  const isOn = (id: string) => !off.includes(id);

  const ranked = [...sources].sort((a, b) => busy(b.reels) - busy(a.reels));
  const colors = colorsFor(ranked.map((s) => s.id), isOn);
  const on = ranked.filter((s) => isOn(s.id));
  const now = on.find((s) => s.id === at) ?? null;

  /** The reels of one automation, or the automations. Nothing to show = no row, unless we are looking at it. */
  const partsOf = (list: { id: string; name: string; reels: Source["reels"] }[], color: Map<string, number>, keep: string | null): Part[] =>
    list.map((s) => {
      const perDay = cut(together(of(s.reels, measure), every.length));
      return { id: s.id, name: s.name, perDay, count: add(perDay), color: paint(color.get(s.id)) };
    }).filter((p) => p.count || p.id === keep).sort((a, b) => b.count - a.count);
  const reelsOf = (s: Source) => {
    const list = [...s.reels].sort((a, b) => busy([b]) - busy([a])).map((r) => ({ id: r.id, name: r.title, reels: [r] }));
    return partsOf(list, colorsFor(list.map((r) => r.id)), reel);
  };

  const automations = partsOf(on, colors, at);
  const drawn = sources.find((s) => s.id === inside);
  const reels = drawn ? reelsOf(drawn) : [];
  const images = new Map(drawn?.reels.map((r) => [r.id, r.image]));

  // The chart: one line per part; the ones without a colour of their own are one gray line together.
  const level = now ? reelsOf(now).filter((r) => !reel || r.id === reel) : automations;
  const own = level.filter((p) => p.count && p.color !== paint(undefined));
  const rest = level.filter((p) => p.count && p.color === paint(undefined));
  const lines: Row[] = own.map((p) => ({ label: p.name, values: p.perDay, color: p.color }));
  if (rest.length) lines.push({ label: rest.length === 1 ? rest[0].name : `${rest.length} others`, values: together(rest.map((p) => p.perDay), length), color: paint(undefined) });
  const totals = together(level.map((p) => p.perDay), length);
  const split = open && lines.length > 1;
  const color = stageColor(spot, measures.length); // the total has the colour of its button
  const known = totals.findIndex((n) => n !== null); // views can start halfway: Instagram only tells the total

  const scope = (now ? now.reels.filter((r) => !reel || r.id === reel) : on.flatMap((s) => s.reels));
  const count = (m: Measure) => {
    const lists = of(scope, m).map(cut);
    return m === "views" && !lists.some((l) => l.some((n) => n !== null)) ? null : add(lists.map(add));
  };

  const back = () => { setAt(null); setReel(null); };
  const enter = (id: string) => { setInside(id); setAt(id); setReel(null); };
  const fold = (to: boolean) => { setOpen(to); if (!to) back(); };
  const turn = (ids: string[]) => { setOff(ids); if (at && ids.includes(at)) back(); };

  const place = automations.findIndex((p) => p.id === now?.id);
  const [most, percent] = [Math.max(0, ...automations.map((p) => p.count)), shares(automations.map((p) => p.count))];
  const [mostReel, percentReel] = [Math.max(0, ...reels.map((p) => p.count)), shares(reels.map((p) => p.count))];
  const reelsHeight = now ? reels.length * REEL : 0;
  const home = Math.max(0, automations.findIndex((p) => p.id === inside)) * ROW; // where that automation is in the list

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-2 gap-y-3">
        <h2 className="card-title mr-auto">Activity</h2>
        <button type="button" aria-label="Choose what to show" aria-expanded={panel === "gear"} aria-controls={gearId} onClick={() => setPanel(panel === "gear" ? null : "gear")} className={`grid h-11 w-11 cursor-pointer place-items-center rounded-full transition active:scale-[0.96] ${panel === "gear" ? "bg-ink text-on-ink" : "bg-fill"}`}>
          <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={GEAR} /></svg>
        </button>
        {sources.length > 1 && (
          <button type="button" aria-expanded={filters} aria-controls={filterId} onClick={() => setPanel(filters ? null : "filters")} className="flex h-11 cursor-pointer items-center gap-2 rounded-[22px] bg-fill px-4 text-[13px] font-medium transition active:scale-[0.98]">
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
            <span className={off.length ? "max-sm:sr-only" : ""}>Filters</span>{off.length > 0 && <span className="num text-muted">{on.length} of {sources.length}</span>}
            <Beak className={`transition-transform ${SLIDE} ${filters ? "rotate-180" : ""}`} />
          </button>
        )}
        <Segmented small label="Period" value={period as (typeof CHOICES)[number]["id"]} onChange={setPeriod} options={[...CHOICES]} />
      </div>

      <Unfold open={panel === "gear"} id={gearId}>
        <div className="mb-4 rounded-[22px] bg-fill px-4 py-2.5">
          <MeasureList chosen={chosen} choose={choose} />
        </div>
      </Unfold>
      {sources.length > 1 && (
        <Unfold open={filters} id={filterId}>
          <div className="mb-4 rounded-[22px] bg-fill p-3">
            <label className="flex cursor-pointer items-center justify-between gap-3 px-1.5 pb-3 text-[14px] font-medium">
              All automations
              <input type="checkbox" role="switch" className="switch" checked={!off.length} onChange={() => turn(off.length ? [] : sources.map((s) => s.id))} />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ranked.map((s) => (
                <button key={s.id} type="button" role="switch" aria-checked={isOn(s.id)} onClick={() => turn(isOn(s.id) ? [...off, s.id] : off.filter((id) => id !== s.id))} className={`flex h-9 max-w-full cursor-pointer items-center gap-2 rounded-full px-3 text-[13px] font-medium transition active:scale-[0.97] ${isOn(s.id) ? "bg-tint" : "bg-tint/30 text-muted"}`}>
                  <i aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full transition-colors" style={isOn(s.id) ? { background: paint(colors.get(s.id)) } : { boxShadow: "inset 0 0 0 1.5px var(--muted)" }} />
                  <span className="truncate">{s.name}</span>
                </button>
              ))}
            </div>
          </div>
        </Unfold>
      )}

      <div className="grid gap-5 md:grid-cols-[190px_minmax(0,1fr)] md:gap-6">
        <div role="group" aria-label="What to show" className="grid grid-cols-3 content-start gap-1.5 md:grid-cols-1">
          {measures.map((m, i) => (
            <button key={m.key} type="button" aria-pressed={m.key === measure} onClick={() => { if (m.key === measure) fold(!open); else { setMeasure(m.key); setOpen(true); } }} className={`flex cursor-pointer flex-col items-start rounded-2xl px-2.5 py-2.5 text-left transition active:scale-[0.98] md:px-4 ${m.key === measure ? "bg-fill" : "hover:bg-fill/60"}`}>
              <span className="num block text-[24px] font-bold leading-none tracking-[-0.02em]"><Amount n={count(m.key)} /></span>
              <span className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium leading-tight text-muted">
                <i aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: stageColor(i, measures.length) }} />{m.label}
              </span>
              {m.key === "emails" && chosen.includes("matches") && !!count("matches") && <span className="mt-0.5 hidden text-[12px] text-muted md:block">{Math.round((count("emails")! / count("matches")!) * 100)}% of the matches</span>}
            </button>
          ))}
        </div>
        <div className="min-w-0">
          {add(totals)
            ? <Chart key={`${measure} ${period} ${at} ${reel}`} range={period === "quarter" ? "quarter" : "month"} days={days} rows={lines.length > 1 ? lines : []} totals={totals} color={color} unit={[one, many]} split={split} />
            : <p className="inset grid min-h-[120px] place-items-center p-4 text-center text-[14px] text-muted">{sources.length && !on.length ? "All automations are switched off in Filters." : measure === "views" && known < 0 ? "Instagram only tells the total views, not the views per day. The app writes the total down every night, so this fills up from tomorrow." : `No ${many} in the ${label.toLowerCase()}.`}</p>}
          {measure === "views" && known > 0 && <p className="pt-3 text-[12px] leading-snug text-muted">Instagram only tells the total. The app writes it down every night, so views per day start on {new Date(`${days[known]}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long" })}.</p>}
        </div>
      </div>

      {on.length > 0 && (
        <>
          <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => fold(!open)} className="mt-3 flex min-h-11 cursor-pointer items-center gap-1.5 text-[14px] font-semibold transition active:opacity-60">
            Where these {many} come from
            <Beak className={`transition-transform ${SLIDE} ${open ? "rotate-180" : ""}`} />
          </button>
          <Unfold open={open} id={listId}>
            <p className="pb-2 pt-1 text-[13px] text-muted">{now ? "Automation:" : "Automations:"}</p>
            {!automations.length && <p className="border-t border-line py-4 text-[14px] text-muted">No {many} in the {label.toLowerCase()}.</p>}
            <div className={`relative overflow-hidden border-t border-line transition-[height] ${SLIDE}`} style={{ height: now ? ROW + reelsHeight : automations.length * ROW }}>
              {automations.map((p, i) => {
                const top = i === place;
                // Inside one: it slides to the top, the ones above it go behind the line, the ones below make room for its reels.
                const y = place < 0 ? i * ROW : (i - place) * ROW + (i > place ? reelsHeight : 0);
                return (
                  <button key={p.id} type="button" inert={place >= 0 && !top} aria-label={top ? `Back to all automations. Now showing ${p.name}, ${p.count.toLocaleString("en")} ${many}` : undefined} onClick={() => (top ? back() : enter(p.id))} className={`absolute inset-x-0 top-0 flex cursor-pointer items-center gap-3 border-b border-line text-left transition-[transform,opacity] ${SLIDE} ${place >= 0 && !top ? "opacity-0" : ""}`} style={{ height: ROW, transform: `translateY(${y}px)` }}>
                    <span aria-hidden className="relative grid h-7 w-7 shrink-0 place-items-center">
                      <i className={`h-2.5 w-2.5 rounded-full transition ${SLIDE} ${top ? "scale-0" : ""}`} style={{ background: p.color }} />
                      <span className={`absolute inset-0 grid place-items-center rounded-full bg-fill transition ${SLIDE} ${top ? "" : "translate-x-2 opacity-0"}`}><Beak className="rotate-90" /></span>
                    </span>
                    <Numbers part={top ? { ...p, color } : p} most={most} all={add(automations.map((x) => x.count))} share={percent[i]} />
                  </button>
                );
              })}
              {/* Hangs under its automation and travels along with it. A new one starts closed, at the place of the row that was pressed. */}
              <div key={inside} inert={!now} className={`absolute inset-x-0 h-(--tall) translate-y-(--y) overflow-hidden transition-[height,translate,opacity] starting:h-0 starting:translate-y-(--home) starting:opacity-0 ${SLIDE} ${now ? "" : "opacity-0"}`} style={{ top: ROW, "--tall": `${reelsHeight}px`, "--y": `${now ? 0 : home}px`, "--home": `${home}px` } as React.CSSProperties}>
                {reels.map((p, i) => (
                  <button key={`${inside} ${p.id}`} type="button" aria-pressed={reel === p.id} onClick={() => setReel(reel === p.id ? null : p.id)} className={`flex w-full cursor-pointer items-center gap-3 pl-6 text-left sm:pl-10 transition-opacity duration-300 ${i ? "border-t border-line" : ""} ${reel && reel !== p.id ? "opacity-35" : ""}`} style={{ height: REEL }}>
                    {images.get(p.id)
                      ? <img src={images.get(p.id)!} alt="" className="h-[54px] w-10 shrink-0 rounded-[10px] bg-fill object-cover" />
                      : <span aria-hidden className="grid h-[54px] w-10 shrink-0 place-items-center rounded-[10px] bg-fill text-muted"><svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{p.id === INBOX ? <path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5 6 15.2a7.5 7.5 0 1 1 14-3.7Z" /> : <path d="M5 4.5h14v15H5zM10 9l5 3-5 3z" />}</svg></span>}
                    <Numbers part={p} most={mostReel} all={add(reels.map((x) => x.count))} share={percentReel[i]} lines="line-clamp-2" />
                  </button>
                ))}
              </div>
            </div>
          </Unfold>
        </>
      )}
    </>
  );
}
