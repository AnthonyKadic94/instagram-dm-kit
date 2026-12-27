"use client";

import { useEffect, useRef, useState } from "react";
import { animate } from "framer-motion";
import { rate, type Stage } from "@/lib/funnel-shape";
import { drawRibbon, middle, reach, ribbonHeight, STEP } from "@/lib/ribbon";

/** From the app's own orange to its own green. */
const COLORS = ["#ffa36b", "#f9b466", "#f0c75e", "#bfd05c", "#86d65a", "#6fc84c"];
const MS = 2000;
const SHEEN = 1300;

const ICONS: Record<string, string> = {
  views: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6",
  start: "M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12zM8.5 12h.01M12 12h.01M15.5 12h.01",
  opened: "M9 11.5V5.2a1.7 1.7 0 0 1 3.4 0v5.3l4.9 1a2.2 2.2 0 0 1 1.7 2.5l-.8 4.2a3 3 0 0 1-3 2.4h-3.6a3 3 0 0 1-2.3-1.1L5 14.9a1.6 1.6 0 0 1 2.4-2.1z",
  follow: "M15 19.5v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M19 8v6M16 11h6",
  email: "M3.5 5.5h17v13h-17zM3.5 6.5l8.5 6.5 8.5-6.5",
  newsletter: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7.5 9h6M7.5 12.5h6M7.5 16h4",
  bought: "M3 4.5h2.2l2.3 10.5h10l2-7.5H6M9 19.5h.01M16 19.5h.01",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
};

/** Time at which an ease-in-out movement has covered this part of the way. */
const when = (part: number) => Math.acos(1 - 2 * part) / Math.PI;

/** 9,400 · 312,400 · 1.24M */
const say = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : Math.round(v).toLocaleString("en"));

/** True from the moment the element is well on the screen. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    let wait: ReturnType<typeof setTimeout>;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { wait = setTimeout(() => setSeen(true), 320); io.disconnect(); } /* first the card arrives, then the paper runs */ }, { rootMargin: "0px 0px -22% 0px" });
    io.observe(ref.current);
    return () => { clearTimeout(wait); io.disconnect(); };
  }, []);
  return { ref, seen };
}

/** Counts to its value when the paper arrives, and from the old to the new value after another choice. */
function Counter({ value, go, delay }: { value: number; go: boolean; delay: number }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    const write = (v: number) => { shown.current = v; if (el.current) el.current.textContent = say(v); };
    if (!go) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return write(value);
    const run = animate(shown.current, value, { duration: 0.65, delay: first.current ? delay / 1000 : 0, ease: "easeInOut", onUpdate: write, onComplete: () => write(value) });
    first.current = false;
    return () => run.stop();
  }, [value, go, delay]);
  return <><span className="sr-only">{value.toLocaleString("en")}</span><span ref={el} aria-hidden>0</span></>;
}

/** The paper itself: runs down once, then a light glides over it. focus = the stage that stands out, -1 = none. */
function Paper({ colors, go, focus }: { colors: string; go: boolean; focus: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(false);
  const target = useRef(focus);
  const wake = useRef(() => {});
  useEffect(() => { target.current = focus; wake.current(); }, [focus]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !go) return;
    const list = colors.split(",");
    const levels = list.map(() => 0);
    let dim = 0; // stays 1 while going from one stage to another
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const paint = (shown: number, sheen: number | null) => {
      const width = canvas.clientWidth;
      if (!width) return; // the page is being closed
      const sharp = Math.min(3, devicePixelRatio || 1);
      const [w, h] = [Math.round(width * sharp), Math.round(canvas.clientHeight * sharp)];
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
      ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
      const card = getComputedStyle(canvas).getPropertyValue("--solid").trim();
      drawRibbon(ctx, width, list, shown, sheen, dim || levels.some(Boolean) ? { levels, dim, card: /^#[0-9a-f]{6}$/i.test(card) ? card : "#ffffff" } : undefined);
    };
    let start = 0;
    let before = 0;
    const tick = (now: number) => {
      frame = 0;
      start ||= now;
      const step = still ? 1 : 1 - Math.exp(-Math.min(50, now - (before || now - 16)) / 85);
      before = now;
      let moving = false;
      const ease = (from: number, to: number) => {
        const next = Math.abs(to - from) < 0.01 ? to : from + (to - from) * step;
        moving ||= next !== to;
        return next;
      };
      levels.forEach((l, i) => { levels[i] = ease(l, i === target.current ? 1 : 0); });
      dim = ease(dim, target.current >= 0 ? 1 : 0);
      const t = now - start;
      const sheen = (t - MS * 0.8) / SHEEN;
      if (done.current || still || sheen >= 1) {
        done.current = true;
        paint(1, null);
      } else paint((1 - Math.cos(Math.PI * Math.min(1, t / MS))) / 2, sheen > 0 ? sheen : null);
      if (moving || !done.current) frame = requestAnimationFrame(tick);
      else before = 0;
    };
    wake.current = () => { frame ||= requestAnimationFrame(tick); };
    wake.current();
    const resized = new ResizeObserver(() => { if (done.current) paint(1, null); });
    resized.observe(canvas);
    return () => {
      wake.current = () => {};
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, [colors, go]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}

/** Colour of a stage. */
export const stageColor = (i: number, stages: number) => COLORS[Math.round((i / Math.max(1, stages - 1)) * (COLORS.length - 1))];

/** A strip of paper that winds its way down. The shape is always the same; only the numbers next to it change. */
export function FunnelRibbon({ stages, picked, onPick, action = "Show" }: { stages: Stage[]; /** Stage explained below the funnel. */ picked?: string | null; onPick?: (key: string) => void; /** What a tap does, for screen readers. */ action?: string }) {
  const [over, setOver] = useState<string | null>(null);
  const focus = stages.findIndex((s) => s.key === (over ?? picked));
  const { ref, seen } = useSeen<HTMLDivElement>();
  const n = stages.length;
  const height = ribbonHeight(n);
  const colors = stages.map((_, i) => stageColor(i, n)).join(",");
  const at = (stage: number) => Math.round(when(Math.min(1, reach(stage, n))) * MS);

  return (
    <div ref={ref} data-paper={seen ? "on" : "off"} className="relative grid grid-cols-[70px_minmax(84px,142px)_minmax(98px,1fr)] gap-x-2.5 pt-6 sm:grid-cols-[74px_190px_minmax(0,1fr)] sm:gap-x-5">
      {/* ---- conversions: an arrow from the middle of one part to the middle of the next, with the rate beside it */}
      <div className="relative" style={{ height }}>
        <span className="absolute -top-6 left-0 whitespace-nowrap text-[12px] font-semibold">Conversion rate</span>
        {stages.slice(1).map((s, i) => {
          const value = rate(stages[i].value, s.value);
          const tall = STEP - 14; // a little room between two arrows
          return (
            <div key={s.key} className="absolute inset-x-0" style={{ top: middle(i) + 7, height: tall }}>
              <span className={`paper-late num absolute left-0 top-1/2 flex w-[50px] -translate-y-1/2 items-center justify-center rounded-full bg-solid py-1.5 font-bold leading-none shadow-[0_2px_10px_rgba(20,21,23,0.12)] ring-1 ring-ink/10 ${value.length > 5 ? "text-[11px]" : "text-[13px]"}`} style={{ animationDelay: `${at(i + 0.5)}ms` }}>
                <span className="sr-only">Conversion rate from “{stages[i].label}” to “{s.label}”: </span>
                {value}
              </span>
              <svg aria-hidden viewBox={`0 0 18 ${tall}`} width={18} height={tall} className="absolute right-0 top-0 overflow-visible text-ink/55" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path className="paper-draw" pathLength={1} d={`M16 1 H13 Q3 1 3 11 V${tall - 11} Q3 ${tall - 1} 13 ${tall - 1} H16`} style={{ animationDelay: `${at(i)}ms`, animationDuration: `${Math.max(250, at(i + 1) - at(i))}ms` }} />
                <path className="paper-late" d={`M12.5 ${tall - 5} L16.5 ${tall - 1} L12.5 ${tall + 3}`} style={{ animationDelay: `${at(i + 1)}ms` }} />
              </svg>
            </div>
          );
        })}
      </div>

      <div aria-hidden className="relative" style={{ height }}>
        <Paper colors={colors} go={seen} focus={focus} />
        {stages.map((s, i) => (
          <span key={s.key} className="paper-late absolute left-1/2 -translate-x-1/2 -translate-y-1/2 text-on-accent/75" style={{ top: middle(i), animationDelay: `${at(i) + 120}ms` }}>
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[s.key.startsWith("next") ? "opened" : s.key] || ICONS.link} /></svg>
          </span>
        ))}
      </div>

      {/* ---- the numbers */}
      <ol className="relative min-w-0" style={{ height }}>
        {stages.map((s, i) => (
          <li key={s.key} className={`absolute inset-x-0 -translate-y-1/2 transition-opacity duration-300 ${focus >= 0 && focus !== i ? "opacity-40" : ""}`} style={{ top: middle(i) }}>
            <div className="paper-side flex flex-col" style={{ animationDelay: `${at(i) + 60}ms` }}>
              <span className="num text-[22px] min-[390px]:text-[24px] font-bold leading-none tracking-[-0.02em]">{s.value === null ? "–" : <Counter value={s.value} go={seen} delay={at(i) + 60} />}</span>
              <span className="mt-1 text-[13px] leading-tight text-muted">{s.label}</span>
            </div>
          </li>
        ))}
      </ol>

      {/* ---- the parts can be chosen, together with the number next to them. The parts touch each other and the whole
          area listens to the cursor, so there is no spot in the funnel where nothing is chosen. */}
      {onPick && (
        <div
          className="absolute left-[80px] right-0 top-6 sm:left-[94px]"
          style={{ height }}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse") return;
            const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
            setOver(stages[Math.max(0, Math.min(n - 1, Math.round((y - middle(0)) / STEP)))].key);
          }}
          onPointerLeave={() => setOver(null)}
        >
          {stages.map((s, i) => {
            const top = i ? middle(i) - STEP / 2 : 0;
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={picked === s.key}
                aria-label={`${action}: ${s.label}`}
                className="group absolute inset-x-0 cursor-pointer outline-none"
                style={{ top, height: (i === n - 1 ? height : middle(i) + STEP / 2) - top }}
                onClick={() => onPick(s.key)}
              >
                <span className="absolute inset-0 rounded-2xl group-focus-visible:ring-2 group-focus-visible:ring-ink/40" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
