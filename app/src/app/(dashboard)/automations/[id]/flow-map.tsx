"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { spring } from "@/components/nav";
import type { Step, StepType } from "@/lib/types";
import { treeOf, type Node } from "./paths";
import { between, STEP_INFO } from "./steps";

/** Sizes of the drawing, before it is made smaller to fit. */
const W = 220, H = 94, GAP = 24, EDGE = 14;
const SMALLEST = 0.66; // smaller than this can't be read: then it scrolls sideways

/** A place on a line where a message can come: before that message, or at the end of the path. */
export type Place = { path?: string; before?: string };
type Point = { x: number; y: number };
type Drawing = {
  cards: (Point & { step: Step })[];
  lines: { id: string; d: string; faint?: boolean }[];
  words: (Point & { id: string; text: string; button?: boolean })[];
  pluses: (Point & { id: string; place: Place })[];
  height: number;
};

const widthOf = (nodes: Node[]): number => Math.max(W, ...nodes.map((n) => n.paths.reduce((sum, p) => sum + widthOf(p.nodes) + GAP, -GAP)));
/** First straight down to y1, then a smooth bend to the end. Always the same form, so a line can glide to its new place. */
const line = (a: Point, y1: number, b: Point) => `M ${a.x} ${a.y} L ${a.x} ${y1} C ${a.x} ${(y1 + b.y) / 2} ${b.x} ${(y1 + b.y) / 2} ${b.x} ${b.y}`;

/** Works out where everything goes: top to bottom, with the paths of a split next to each other. */
export function draw(steps: Step[], trigger: string): Drawing {
  const out: Drawing = { cards: [], lines: [], words: [], pluses: [], height: 0 };
  /** Draws the messages of one path from this point down. Gives the points where it ends. */
  const run = (nodes: Node[], path: string | undefined, start: Point): Point[] => {
    const x = start.x;
    let ends = [start];
    nodes.forEach(({ step, paths }, k) => {
      const before = nodes[k - 1];
      const id = step.id!;
      let y = Math.max(...ends.map((e) => e.y));
      const from = y;
      if (before?.paths.length) y += 56; // the paths come together again
      const text = !before ? "" : before.paths.length ? "Then, for everyone" : between(steps, steps.indexOf(before.step), trigger);
      if (text) out.words.push({ id: `${id}-word`, x, y: (y += 26), text });
      out.pluses.push({ id: `${id}-plus`, x, y: (y += 36), place: { path, before: id } });
      y += 30;
      // Several lines come together above the words; from there it is one line.
      const meet = before?.paths.length ? from + 56 : from;
      ends.forEach((e, n) => out.lines.push({ id: `${id}-in${n}`, d: line(e, from, { x, y: meet }) }));
      if (before?.paths.length || ends.length === 1) out.lines.push({ id: `${id}-down`, d: line({ x, y: meet }, meet, { x, y }) });
      out.cards.push({ step, x, y });
      y += H;
      if (!paths.length) return void (ends = [{ x, y }]);
      const widths = paths.map((p) => widthOf(p.nodes));
      let left = x - (widths.reduce((a, b) => a + b, 0) + GAP * (paths.length - 1)) / 2;
      ends = paths.flatMap((p, n) => {
        const at = left + widths[n] / 2;
        left += widths[n] + GAP;
        out.lines.push({ id: `${p.path}-split`, d: line({ x, y }, y, { x: at, y: y + 56 }) });
        out.words.push({ id: `${p.path}-word`, x: at, y: y + 66, text: p.choice.label || `Button ${n + 1}`, button: true });
        return run(p.nodes, p.path, { x: at, y: y + 66 });
      });
    });
    const last = nodes.at(-1);
    if (last?.paths.length && path) return ends; // these lines go on to where everyone comes together
    const joins = !!last?.paths.length;
    const bottom = Math.max(...ends.map((e) => e.y));
    const y = bottom + (joins ? 56 : 0);
    const end = { x, y: y + (joins ? 62 : 36) };
    if (joins) {
      ends.forEach((e, n) => out.lines.push({ id: `end-in${n}`, d: line(e, bottom, { x, y }), faint: true }));
      out.words.push({ id: "end-word", x, y: y + 26, text: "For everyone" });
    }
    out.lines.push({ id: `${path ?? "end"}-down`, d: line({ x, y }, y, end), faint: joins });
    out.pluses.push({ id: `${path ?? "end"}-plus`, ...end, place: { path } });
    out.height = Math.max(out.height, end.y + 30);
    return [end];
  };
  const tree = treeOf(steps);
  run(tree, undefined, { x: widthOf(tree) / 2 + EDGE, y: 50 });
  return out;
}

const glide = { type: "spring", stiffness: 260, damping: 32 } as const;

/** The conversation as a drawing: cards with smooth lines. A plus on a line adds a message there, a tap on a card changes it. */
export function FlowMap({ steps, trigger, start, problem, addable, onAdd, onOpen }: {
  steps: Step[];
  trigger: string;
  /** What starts it, for the top of the drawing. */
  start: string;
  problem: (i: number) => string | undefined;
  /** Which kinds of message can come at this place. */
  addable: (at: Place) => StepType[];
  onAdd: (t: StepType, at: Place) => void;
  onOpen: (id: string) => void;
}) {
  const { cards, lines, words, pluses, height } = draw(steps, trigger);
  const width = widthOf(treeOf(steps)) + 2 * EDGE;
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setRoom(el.clientWidth);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const scale = room ? Math.min(1, Math.max(SMALLEST, room / width)) : 1;
  // Wider than the screen: begin in the middle, where the first message is.
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [width, scale]);
  const [adding, setAdding] = useState<{ place: Place; button: HTMLElement } | null>(null);

  return (
    <div ref={box} data-testid="flow-map" className="overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-[28px] bg-tint/30 py-5 ring-1 ring-ink/5" onScroll={() => setAdding(null)}>
      <div className="mx-auto overflow-hidden" style={{ width: width * scale, height: height * scale }}>
        <div className="relative" style={{ width, height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
          <svg aria-hidden width={width} height={height} className="absolute inset-0 text-ink" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {lines.map((l) => <motion.path key={l.id} initial={{ d: l.d, opacity: 0 }} animate={{ d: l.d, opacity: l.faint ? 0.16 : 0.32 }} transition={glide} strokeDasharray={l.faint ? "2 7" : undefined} />)}
          </svg>
          <Spot x={width / 2} y={26}><span className="block max-w-[260px] truncate rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-on-ink">{start}</span></Spot>
          {words.map((w) => (
            <Spot key={w.id} x={w.x} y={w.y}>
              <span title={w.text} className={`block truncate rounded-full bg-solid px-3 py-1 text-[12px] ${w.button ? "font-semibold ring-1 ring-ink/15" : "font-medium text-muted"}`} style={{ maxWidth: W }}>{w.text}</span>
            </Spot>
          ))}
          {cards.map(({ step, x, y }) => {
            const i = steps.indexOf(step), wrong = problem(i);
            const text = "text" in step ? step.text : step.type === "tag" ? step.tag : `${step.seconds} second${step.seconds === 1 ? "" : "s"}`;
            return (
              <Spot key={step.id} x={x} y={y + H / 2}>
                <button type="button" data-map-card={step.id} onClick={() => onOpen(step.id!)} style={{ width: W, height: H }} className={`card flex cursor-pointer flex-col gap-1.5 !rounded-[22px] p-3 text-left transition-[scale] hover:scale-[1.02] active:scale-[0.98] ${wrong ? "ring-2 ring-orange/60" : ""}`}>
                  <span className="flex w-full items-center gap-2 text-[14px] font-semibold leading-tight">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-fill text-[14px]">{STEP_INFO[step.type].icon}</span>
                    <span className="min-w-0 truncate"><span className="mr-1 text-muted">{i + 1}.</span>{STEP_INFO[step.type].label}</span>
                  </span>
                  <span className={`line-clamp-2 w-full text-[12.5px] leading-[17px] [overflow-wrap:anywhere] ${wrong ? "font-medium text-orange" : "text-muted"}`}>{wrong || text.replace(/\s+/g, " ").trim() || "No text yet"}</span>
                </button>
              </Spot>
            );
          })}
          {pluses.map((p) => addable(p.place).length > 0 && (
            <Spot key={p.id} x={p.x} y={p.y}>
              <button type="button" aria-label="Add a message here" title="Add a message here" aria-haspopup="menu" onClick={(e) => setAdding({ place: p.place, button: e.currentTarget })} className={`grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-solid text-ink shadow-[0_2px_10px_rgba(20,21,23,0.16)] ring-1 ring-ink/15 transition hover:scale-110 active:scale-90 ${adding?.place.path === p.place.path && adding?.place.before === p.place.before ? "!bg-ink !text-on-ink" : ""}`}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
              </button>
            </Spot>
          ))}
        </div>
      </div>
      {adding && <AddMenu button={adding.button} types={addable(adding.place)} onClose={() => setAdding(null)} onPick={(t) => { setAdding(null); onAdd(t, adding.place); }} />}
    </div>
  );
}

/** Something with its middle at this point; it glides along when the drawing changes. */
function Spot({ x, y, children }: Point & { children: React.ReactNode }) {
  return <motion.div className="absolute left-0 top-0" initial={{ x, y, opacity: 0 }} animate={{ x, y, opacity: 1 }} transition={glide}><div className="w-max -translate-x-1/2 -translate-y-1/2">{children}</div></motion.div>;
}

/** The kinds of message, next to the plus that was tapped. On top of the page, so the drawing can't cut it off. */
function AddMenu({ button, types, onPick, onClose }: { button: HTMLElement; types: StepType[]; onPick: (t: StepType) => void; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden", top: 0, left: 0 });
  useLayoutEffect(() => {
    const at = button.getBoundingClientRect(), own = menu.current!;
    const left = Math.min(innerWidth - own.offsetWidth - 12, Math.max(12, at.left + at.width / 2 - own.offsetWidth / 2));
    const below = at.bottom + 10 + own.offsetHeight + 100 < innerHeight || at.top < own.offsetHeight + 20; // 100 = the save bar
    setStyle({ left: left + scrollX, top: scrollY + (below ? at.bottom + 10 : at.top - 10 - own.offsetHeight) });
  }, [button]);
  useEffect(() => {
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { onClose(); button.focus({ preventScroll: true }); } };
    const away = (e: PointerEvent) => { if (!menu.current?.contains(e.target as globalThis.Node) && !button.contains(e.target as globalThis.Node)) onClose(); };
    window.addEventListener("keydown", esc);
    window.addEventListener("pointerdown", away);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("pointerdown", away); };
  }, [button, onClose]);
  return createPortal(
    <motion.div ref={menu} role="menu" aria-label="Add a message here" style={style} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={spring} className="absolute z-40 flex w-[300px] flex-wrap justify-center gap-2 rounded-[24px] bg-solid p-4 shadow-[0_18px_60px_rgba(0,0,0,0.3)] ring-1 ring-ink/10">
      {types.map((t) => <button key={t} type="button" role="menuitem" title={STEP_INFO[t].help} className="btn btn-sm" onClick={() => onPick(t)}>{STEP_INFO[t].icon} {STEP_INFO[t].label}</button>)}
    </motion.div>,
    document.body,
  );
}
