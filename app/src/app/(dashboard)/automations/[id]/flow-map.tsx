"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as Press, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { spring } from "@/components/nav";
import type { Step, StepType } from "@/lib/types";
import { Card } from "./flow";
import { branchKinds, canGo, liveSteps, looseRoots, treeOf, withBelow, type BranchKind, type Node, type Place } from "./paths";
import { between, STEP_INFO } from "./steps";

/** Sizes of the drawing, before it is made smaller to fit. */
const W = 220, H = 94, GAP = 24, EDGE = 14;
const OPEN = 640, OPEN_MIN = 380; // an open card is as wide as there is room for, between these
const APART = 70; // between the conversation and a loose branch
const SMALLEST = 0.66; // smaller than this can't be read: then it scrolls sideways

type Point = { x: number; y: number };
/** The card that is open, with the room it needs. */
type Opened = { id: string; w: number; h: number };
type Drawing = {
  cards: (Point & { step: Step })[];
  lines: { id: string; d: string; faint?: boolean }[];
  words: (Point & { id: string; text: string; button?: boolean })[];
  pluses: (Point & { id: string; place: Place })[];
  /** The names on top of the loose branches. */
  heads: (Point & { id: string })[];
  height: number;
};

/** A follow check with two ways: who already follows never sees its card, so that way goes around it. */
const around = (n: Node) => n.step.type === "follow_gate" && n.paths.length === 2;
const cardWidth = (n: Node, o?: Opened) => (n.step.id === o?.id ? Math.max(W, o!.w) : W);
const pathWidths = (n: Node, o?: Opened) => n.paths.map((p) => Math.max(widthOf(p.nodes, o), around(n) && p.path.endsWith(".new") ? cardWidth(n, o) : 0));
const widthOf = (nodes: Node[], o?: Opened): number => Math.max(W, ...nodes.map((n) => Math.max(cardWidth(n, o), pathWidths(n, o).reduce((sum, w) => sum + w + GAP, -GAP))));
/** The conversation, with the loose branches at its right. Everything together has its middle at x = 0. */
function sideBySide(steps: Step[], o?: Opened) {
  const parts = [undefined, ...looseRoots(steps)].map((path) => { const nodes = treeOf(steps, path); return { path, nodes, w: widthOf(nodes, o) }; });
  const width = parts.reduce((sum, p) => sum + p.w + APART, -APART);
  let left = -width / 2;
  return { width, parts: parts.map((p) => { const x = left + p.w / 2; left += p.w + APART; return { ...p, x }; }) };
}
/** First straight down to y1, then a smooth bend to the end. Always the same form, so a line can glide to its new place. */
const line = (a: Point, y1: number, b: Point) => `M ${a.x} ${a.y} L ${a.x} ${y1} C ${a.x} ${(y1 + b.y) / 2} ${b.x} ${(y1 + b.y) / 2} ${b.x} ${b.y}`;

/** Works out where everything goes: top to bottom, with the paths of a split next to each other. */
export function draw(steps: Step[], trigger: string, open?: Opened): Drawing {
  const out: Drawing = { cards: [], lines: [], words: [], pluses: [], heads: [], height: 0 };
  /** Draws the messages of one path from this point down. Gives the points where it ends. */
  const run = (nodes: Node[], path: string | undefined, start: Point): Point[] => {
    const x = start.x;
    let ends = [start];
    nodes.forEach((node, k) => {
      const { step, paths } = node;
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
      const tall = open?.id === id ? open.h : H, widths = pathWidths(node, open);
      if (around(node)) {
        // Left: the follow check and what comes once they follow. Right: who already did.
        const [old, fresh] = paths, begin = x - (widths[0] + GAP + widths[1]) / 2;
        const l = begin + widths[1] / 2, r = begin + widths[1] + GAP + widths[0] / 2, top = y + 66;
        out.lines.push({ id: `${fresh.path}-split`, d: line({ x, y }, y, { x: l, y: y + 56 }) }, { id: `${old.path}-split`, d: line({ x, y }, y, { x: r, y: y + 56 }) });
        out.words.push({ id: `${fresh.path}-word`, x: l, y: top, text: "Doesn’t follow you yet", button: true }, { id: `${old.path}-word`, x: r, y: top, text: "Already follows you", button: true });
        out.lines.push({ id: `${id}-to`, d: line({ x: l, y: top }, top, { x: l, y: top + 38 }) });
        out.cards.push({ step, x: l, y: top + 38 });
        const under = top + 38 + tall;
        out.lines.push({ id: `${fresh.path}-then`, d: line({ x: l, y: under }, under, { x: l, y: under + 26 }) });
        out.words.push({ id: `${fresh.path}-once`, x: l, y: under + 26, text: "Once they follow you" });
        ends = [...run(fresh.nodes, fresh.path, { x: l, y: under + 26 }), ...run(old.nodes, old.path, { x: r, y: top })];
        return;
      }
      out.cards.push({ step, x, y });
      y += tall;
      if (!paths.length) return void (ends = [{ x, y }]);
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
  for (const { path, nodes, x } of sideBySide(steps, open).parts) {
    if (path) out.heads.push({ id: path, x, y: 26 });
    run(nodes, path, { x, y: 50 });
  }
  return out;
}

const glide = { type: "spring", stiffness: 260, damping: 32 } as const;

const HOLD = 320, SNAP = 110; // how long to hold a card before it moves (ms), and how close it has to be to a plus (px)
const PLUS = "grid h-8 w-8 cursor-pointer place-items-center rounded-full shadow-[0_2px_10px_rgba(20,21,23,0.16)] ring-1 transition";
const samePlace = (a: Place | null | undefined, b: Place) => !!a && a.path === b.path && a.before === b.before;
/** Near an edge the page (or the drawing) moves along, so every place can be reached. True when it moved. */
function moveAlong(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect(), push = (p: number, a: number, b: number) => (p < a + 70 ? -Math.min(14, (a + 70 - p) / 4) : p > b - 70 ? Math.min(14, (p - b + 70) / 4) : 0);
  const dy = push(y, 0, innerHeight - 60), dx = push(x, Math.max(0, r.left), Math.min(innerWidth, r.right));
  const was = [scrollY, el.scrollLeft];
  if (dy) window.scrollBy({ top: dy, behavior: "instant" });
  if (dx) el.scrollLeft += dx;
  return was[0] !== scrollY || was[1] !== el.scrollLeft;
}
type Dragged = { ids: Set<string>; x: number; y: number; to: Place | null };

/**
 * The conversation as a drawing: cards with smooth lines. A plus on a line adds a message or a branch there, a tap on a card opens it
 * right there. Cards can be chosen (Select, Shift-click, or a box drawn with the mouse) to copy, remove or move them. A card is dragged to
 * a plus with the mouse, or by holding it with a finger.
 */
export function FlowMap({ steps, trigger, start, problem, addable, onAdd, onBranch, onMove, onCopy, onDelete, onUndo, opened, onOpen, body, onSteps, onRemove }: {
  /** The conversation, and after it the loose branches (see paths.ts). */
  steps: Step[];
  trigger: string;
  /** What starts it, for the top of the drawing. */
  start: string;
  problem: (i: number) => string | undefined;
  /** Which kinds of message can come at this place. */
  addable: (at: Place) => StepType[];
  onAdd: (t: StepType, at: Place) => void;
  onBranch: (kind: BranchKind, at: Place) => void;
  onMove: (ids: Set<string>, to: Place) => void;
  /** Makes a loose copy and gives the ids of its messages. */
  onCopy: (ids: Set<string>) => Set<string>;
  onDelete: (ids: Set<string>) => void;
  /** Takes back the last copy, move or removal. Missing when there is nothing to take back. */
  onUndo?: () => void;
  /** The one card that is open. */
  opened: string | null;
  onOpen: (id: string | null) => void;
  /** What is in an open card: the same as in the list. */
  body: (i: number) => ReactNode;
  onSteps: (steps: Step[]) => void;
  onRemove: (i: number) => void;
}) {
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
  // Opening a card doesn't change the size of the rest.
  const plain = sideBySide(steps).width;
  const scale = room ? Math.min(1, Math.max(SMALLEST, room / (plain + 2 * EDGE))) : 1;
  const [tall, setTall] = useState(H);
  // The open card has its normal size, also when the drawing is made smaller. Its neighbours stay in view if that leaves enough room.
  const id = opened && steps.some((s) => s.id === opened) ? opened : null;
  const space = room / scale - 2 * EDGE, widest = Math.min(OPEN / scale, space);
  const over = id ? Math.max(0, sideBySide(steps, { id, w: widest, h: 0 }).width - space) : 0;
  const open = id && room ? { id, w: Math.max(widest - over, Math.min(OPEN_MIN / scale, space), W), h: tall / scale } : undefined;
  const { cards, lines, words, pluses, heads, height } = draw(steps, trigger, open);
  const width = sideBySide(steps, open).width + 2 * EDGE;
  // Wider than the screen: begin in the middle.
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [width, scale]);
  // An open card that is partly outside: bring it to the middle.
  const openX = open ? cards.find((c) => c.step.id === open.id)!.x * scale : 0;
  useEffect(() => {
    const el = box.current;
    if (el && id) el.scrollTo({ left: (el.scrollWidth - el.clientWidth) / 2 + openX, behavior: "smooth" });
  }, [id, openX]);
  const [adding, setAdding] = useState<{ place: Place; button: HTMLElement } | null>(null);

  /* ---- choosing several cards */
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const chosen = new Set([...picked].filter((x) => steps.some((s) => s.id === x))); // one can be gone by now
  const stop = useCallback(() => { setSelecting(false); setPicked(new Set()); }, []);
  /** A card always takes along what is below its buttons, so choosing one chooses those too. */
  const toggle = (card: string) => {
    onOpen(null);
    setAdding(null);
    setSelecting(true);
    const now = new Set(chosen);
    if (now.has(card)) {
      now.delete(card);
      for (const other of chosen) if (withBelow(steps, new Set([other])).includes(card)) now.delete(other);
    } else for (const x of withBelow(steps, new Set([card]))) now.add(x);
    setPicked(now);
  };
  useEffect(() => {
    if (!selecting) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") stop(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [selecting, stop]);
  const move = (ids: Set<string>, to: Place) => { onMove(ids, to); stop(); };

  /* ---- holding a card and dragging it to a plus */
  const [drag, setDrag] = useState<Dragged | null>(null);
  const dragging = useRef<Dragged | null>(null);
  const handled = useRef(false); // the click that comes after letting go doesn't open the card
  const targets = useRef<Map<string, { el: HTMLElement; place: Place }>>(new Map());
  const letGo = useRef<(() => void) | null>(null);
  useEffect(() => () => letGo.current?.(), []);
  // Once a card is picked up, the finger moves the card and not the page.
  useEffect(() => {
    const el = box.current!;
    const hold = (e: TouchEvent) => { if (dragging.current) e.preventDefault(); };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => el.removeEventListener("touchmove", hold);
  }, []);
  const press = (e: Press, card: string) => {
    handled.current = false;
    if (e.button || !e.isPrimary || e.shiftKey || e.metaKey || e.ctrlKey) return;
    letGo.current?.();
    const from = { x: e.clientX, y: e.clientY }, own = e.pointerId;
    const ids = chosen.has(card) ? chosen : new Set(withBelow(steps, new Set([card])));
    let frame = 0;
    const show = (d: Dragged | null) => { dragging.current = d; setDrag(d); };
    const at = (x: number, y: number) => {
      let to: Place | null = null, best = SNAP;
      for (const { el, place } of targets.current.values()) {
        if (!el.isConnected || !canGo(steps, ids, place)) continue;
        const r = el.getBoundingClientRect(), far = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
        if (far < best) { best = far; to = place; }
      }
      show({ ids, x, y, to });
    };
    const along = () => {
      const d = dragging.current, el = box.current;
      if (!d || !el) return;
      if (moveAlong(el, d.x, d.y)) at(d.x, d.y);
      frame = requestAnimationFrame(along);
    };
    const pickUp = () => {
      clearTimeout(timer);
      handled.current = true;
      onOpen(null);
      setAdding(null);
      navigator.vibrate?.(12);
      at(from.x, from.y);
      frame = requestAnimationFrame(along);
    };
    const timer = setTimeout(pickUp, HOLD);
    const moved = (ev: PointerEvent) => {
      if (ev.pointerId !== own) return;
      if (dragging.current) at(ev.clientX, ev.clientY);
      else if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 8) {
        if (ev.pointerType !== "mouse") return end(); // a finger that scrolls
        pickUp();
        at(ev.clientX, ev.clientY);
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== own) return;
      const d = dragging.current;
      end();
      if (d?.to) move(d.ids, d.to);
    };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") end(); };
    function end() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", esc);
      letGo.current = null;
      if (dragging.current) show(null);
    }
    letGo.current = end;
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", esc);
  };

  /* ---- drawing a box around cards with the mouse, as on a desktop */
  const [frameBox, setFrameBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const drawBox = (e: Press) => {
    const el = box.current!, r = el.getBoundingClientRect();
    if (e.pointerType !== "mouse" || e.button || (e.target as Element).closest("button, a, input, textarea, select, label, .card, [role=menu]") || e.clientY > r.top + el.clientHeight) return;
    letGo.current?.();
    const from = { x: e.clientX - r.left + el.scrollLeft, y: e.clientY - r.top }, before = e.shiftKey || e.metaKey ? chosen : new Set<string>(); // Shift adds to what was chosen
    let last = { x: e.clientX, y: e.clientY }, drawing = false, frame = 0;
    const show = () => {
      const now = el.getBoundingClientRect(), x = from.x + now.left - el.scrollLeft, y = from.y + now.top;
      const area = { left: Math.min(x, last.x), top: Math.min(y, last.y), width: Math.abs(x - last.x), height: Math.abs(y - last.y) };
      setFrameBox(area);
      const hit = [...el.querySelectorAll<HTMLElement>("[data-map-card]")].filter((c) => {
        const b = c.getBoundingClientRect();
        return b.left < area.left + area.width && b.right > area.left && b.top < area.top + area.height && b.bottom > area.top;
      }).map((c) => c.dataset.mapCard!);
      setPicked(new Set([...before, ...withBelow(steps, new Set(hit))]));
    };
    const along = () => { if (moveAlong(el, last.x, last.y)) show(); frame = requestAnimationFrame(along); };
    const moved = (ev: PointerEvent) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!drawing) {
        if (Math.hypot(last.x - e.clientX, last.y - e.clientY) < 6) return;
        drawing = true;
        onOpen(null);
        setAdding(null);
        setSelecting(true);
        frame = requestAnimationFrame(along);
      }
      show();
    };
    const up = () => { if (!drawing && !before.size) stop(); end(); }; // a click next to the cards lets them go
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") end(); };
    function end() {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", esc);
      letGo.current = null;
      setFrameBox(null);
    }
    letGo.current = end;
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", esc);
  };
  // Drawing a box shouldn't select the words in the drawing.
  const noText = (e: { target: EventTarget; preventDefault: () => void }) => { if (!(e.target as Element).closest("button, a, input, textarea, select, label, .card, [role=menu]")) { (document.activeElement as HTMLElement | null)?.blur?.(); e.preventDefault(); } };

  const live = liveSteps(steps).length;
  const target = (key: string, place: Place) => (el: HTMLElement | null) => { if (el) targets.current.set(key, { el, place }); else targets.current.delete(key); };
  const carried = drag && steps.filter((s) => drag.ids.has(s.id!));

  return (
    <div className="space-y-3">
    <div className="flex min-h-9 flex-wrap items-center gap-2 px-1">
      {selecting ? (
        <>
          <span role="status" className="mr-1 text-[14px] font-medium">{chosen.size ? `${chosen.size} selected` : <>Tap the cards you want<span className="max-md:hidden">, or draw a box around them</span></>}</span>
          <button type="button" className="btn btn-sm" disabled={!chosen.size} onClick={() => setPicked(onCopy(chosen))}>Duplicate</button>
          <button type="button" className="btn-danger btn-sm" disabled={!chosen.size} onClick={() => { onDelete(chosen); stop(); }}>Remove</button>
          <button type="button" className="btn btn-sm" onClick={stop}>Done</button>
        </>
      ) : (
        <button type="button" className="btn btn-sm" disabled={!steps.length} onClick={() => { onOpen(null); setSelecting(true); }}>Select</button>
      )}
      {onUndo && <button type="button" className="btn btn-sm" onClick={() => { stop(); onUndo(); }}>Undo</button>}
      {selecting && chosen.size > 0 && <span className="basis-full text-[13px] text-muted">Drag them to a +, or tap a + to put them there.<span className="md:hidden"> Hold a card to drag.</span></span>}
    </div>
    <div ref={box} data-testid="flow-map" className="overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-[28px] bg-tint/30 py-5 ring-1 ring-ink/5" onScroll={() => setAdding(null)} onPointerDown={drawBox} onMouseDown={noText}>
      <motion.div className="relative mx-auto overflow-hidden" style={{ width: width * scale }} initial={false} animate={{ height: height * scale }} transition={glide}>
        <div className="absolute left-1/2 top-0" style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}>
          <svg aria-hidden width="1" height="1" className="absolute left-0 top-0 overflow-visible text-ink" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {lines.map((l) => <motion.path key={l.id} initial={{ d: l.d, opacity: 0 }} animate={{ d: l.d, opacity: l.faint ? 0.16 : 0.32 }} transition={glide} strokeDasharray={l.faint ? "2 7" : undefined} />)}
          </svg>
          <Spot x={sideBySide(steps, open).parts[0].x} y={26}><span className="block max-w-[260px] truncate rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-on-ink">{start}</span></Spot>
          {heads.map((h) => <Spot key={h.id} x={h.x} y={h.y}><span title="Nobody gets these messages yet. Drag them to a + in the conversation." className="block rounded-full border border-dashed border-ink/35 bg-solid px-4 py-2 text-[13px] font-semibold text-muted">Not connected yet</span></Spot>)}
          {words.map((w) => (
            <Spot key={w.id} x={w.x} y={w.y}>
              <span title={w.text} className={`block truncate rounded-full bg-solid px-3 py-1 text-[12px] ${w.button ? "font-semibold ring-1 ring-ink/15" : "font-medium text-muted"}`} style={{ maxWidth: W }}>{w.text}</span>
            </Spot>
          ))}
          {cards.map(({ step, x, y }) => {
            const i = steps.indexOf(step), wrong = problem(i), own = open?.id === step.id ? open : null, on = chosen.has(step.id!);
            const ring = on ? "ring-[3px] ring-ink" : wrong && !own ? "ring-2 ring-orange/60" : "";
            return (
              <Spot key={step.id} x={x} y={y} top>
                <motion.div className={`card relative !rounded-[22px] ${own ? "" : "transition-[scale,opacity] hover:scale-[1.02] active:scale-[0.98]"} ${ring} ${drag?.ids.has(step.id!) ? "opacity-30" : ""}`} style={{ overflow: "hidden" }} initial={false} animate={{ width: own ? own.w : W, height: own ? own.h : H }} transition={glide}>
                <AnimatePresence initial={false}>
                {own ? (
                  <motion.div key="open" className="absolute left-1/2 top-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                    <Fields width={own.w * scale} scale={scale} onHeight={setTall}>
                      <Card bare steps={steps} i={i} opened={new Set([step.id!])} onToggle={() => onOpen(null)} body={body} problem={problem} onSteps={onSteps} onRemove={onRemove} />
                    </Fields>
                  </motion.div>
                ) : (
                <motion.button key="closed" type="button" aria-expanded={selecting ? undefined : false} aria-pressed={selecting ? on : undefined} data-map-card={step.id}
                  onPointerDown={(e) => press(e, step.id!)} onContextMenu={(e) => { if (dragging.current || matchMedia("(pointer: coarse)").matches) e.preventDefault(); }}
                  onClick={(e) => { if (handled.current) return void (handled.current = false); if (selecting || e.shiftKey || e.metaKey) toggle(step.id!); else onOpen(step.id!); }}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} style={{ width: W, height: H, x: "-50%", WebkitTouchCallout: "none" }} className="absolute left-1/2 top-0 flex cursor-pointer select-none flex-col gap-1.5 p-3 text-left">
                  <Closed step={step} number={i < live ? i + 1 : undefined} wrong={wrong} />
                </motion.button>
                )}
                </AnimatePresence>
                </motion.div>
              </Spot>
            );
          })}
          {pluses.map((p) => {
            const moving = drag?.ids ?? (selecting && chosen.size ? chosen : null);
            const fits = moving ? canGo(steps, moving, p.place) : !selecting;
            const active = samePlace(drag?.to, p.place), name = moving ? "Put the selected messages here" : "Add a message or branch here";
            return fits && (moving || addable(p.place).length > 0) && (
              <Spot key={p.id} x={p.x} y={p.y}>
                <button ref={target(p.id, p.place)} type="button" aria-label={name} title={name} aria-haspopup={moving ? undefined : "menu"} onClick={(e) => (moving ? move(moving, p.place) : setAdding({ place: p.place, button: e.currentTarget }))} className={`${PLUS} ${active ? "scale-150 bg-green text-ink ring-green" : samePlace(adding?.place, p.place) ? "bg-ink text-on-ink ring-ink" : `bg-solid text-ink hover:scale-110 active:scale-90 ${moving ? "ring-2 ring-green" : "ring-ink/15"}`}`}>
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
                </button>
              </Spot>
            );
          })}
        </div>
      </motion.div>
      {adding && <AddMenu button={adding.button} types={addable(adding.place)} branches={branchKinds(steps, adding.place)} onClose={() => setAdding(null)} onPick={(t) => { setAdding(null); onAdd(t, adding.place); }} onBranch={(kind) => { setAdding(null); onBranch(kind, adding.place); }} />}
      {frameBox && createPortal(<div aria-hidden data-testid="select-box" className="pointer-events-none fixed z-40 rounded-lg border border-ink/50 bg-ink/10" style={frameBox} />, document.body)}
      {drag && carried?.[0] && createPortal(
        <div aria-hidden className="pointer-events-none fixed left-0 top-0 z-50" style={{ transform: `translate(${drag.x}px, ${drag.y}px) translate(-50%, 26px) rotate(-2deg)` }}>
          {carried.length > 1 && <span className="card absolute inset-0 translate-x-2 translate-y-2 !rounded-[22px]" />}
          <div className="card relative flex flex-col gap-1.5 !rounded-[22px] p-3 shadow-[0_18px_50px_rgba(0,0,0,0.28)]" style={{ width: W, height: H }}><Closed step={carried[0]} /></div>
          {carried.length > 1 && <span className="absolute -right-2 -top-2 grid h-7 min-w-7 place-items-center rounded-full bg-ink px-2 text-[13px] font-semibold text-on-ink">{carried.length}</span>}
        </div>,
        document.body,
      )}
    </div>
    </div>
  );
}

/** What a closed card shows: the kind of message and how it begins. */
function Closed({ step, number, wrong }: { step: Step; number?: number; wrong?: string }) {
  const text = "text" in step ? step.text : step.type === "tag" ? step.tag : `${step.seconds} second${step.seconds === 1 ? "" : "s"}`;
  return (
    <>
      <span className="flex w-full items-center gap-2 text-[14px] font-semibold leading-tight">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-fill text-[14px]">{STEP_INFO[step.type].icon}</span>
        <span className="min-w-0 truncate">{number && <span className="mr-1 text-muted">{number}.</span>}{STEP_INFO[step.type].label}</span>
      </span>
      <span className={`line-clamp-2 w-full text-[12.5px] leading-[17px] [overflow-wrap:anywhere] ${wrong ? "font-medium text-orange" : "text-muted"}`}>{wrong || text.replace(/\s+/g, " ").trim() || "No text yet"}</span>
    </>
  );
}

/** The open card at its normal size, also in a drawing that is made smaller. Tells how tall it is, so the rest can make room. */
function Fields({ width, scale, onHeight, children }: { width: number; scale: number; onHeight: (h: number) => void; children: ReactNode }) {
  const own = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = own.current!;
    const tell = () => onHeight(el.offsetHeight);
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    el.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true });
    return () => watch.disconnect();
  }, [onHeight]);
  return <div ref={own} style={{ width, transform: `scale(${1 / scale}) translateX(-50%)`, transformOrigin: "0 0" }}>{children}</div>;
}

/** Something with its middle (or the middle of its top) at this point; it glides along when the drawing changes. */
function Spot({ x, y, top, children }: Point & { top?: boolean; children: ReactNode }) {
  return <motion.div className="absolute left-0 top-0" initial={{ x, y, opacity: 0 }} animate={{ x, y, opacity: 1 }} transition={glide}><div className={`w-max -translate-x-1/2 ${top ? "" : "-translate-y-1/2"}`}>{children}</div></motion.div>;
}

const BRANCHES: Record<BranchKind, string> = { follow: "👀 If they follow you or not", button: "👆 Which button they tap", email: "📬 Yes or no to your emails" };

/** The kinds of message, next to the plus that was tapped. On top of the page, so the drawing can't cut it off. */
function AddMenu({ button, types, branches, onPick, onBranch, onClose }: { button: HTMLElement; types: StepType[]; branches: BranchKind[]; onPick: (t: StepType) => void; onBranch: (kind: BranchKind) => void; onClose: () => void }) {
  const [split, setSplit] = useState(false); // "Add branch" was tapped: now by what
  const menu = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden", top: 0, left: 0 });
  useLayoutEffect(() => {
    const at = button.getBoundingClientRect(), own = menu.current!;
    const left = Math.min(innerWidth - own.offsetWidth - 12, Math.max(12, at.left + at.width / 2 - own.offsetWidth / 2));
    const below = at.bottom + 10 + own.offsetHeight + 100 < innerHeight || at.top < own.offsetHeight + 20; // 100 = the save bar
    setStyle({ left: left + scrollX, top: scrollY + (below ? at.bottom + 10 : at.top - 10 - own.offsetHeight) });
  }, [button, split]);
  useEffect(() => {
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { onClose(); button.focus({ preventScroll: true }); } };
    const away = (e: PointerEvent) => { if (!menu.current?.contains(e.target as globalThis.Node) && !button.contains(e.target as globalThis.Node)) onClose(); };
    window.addEventListener("keydown", esc);
    window.addEventListener("pointerdown", away);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("pointerdown", away); };
  }, [button, onClose, split]);
  return createPortal(
    <motion.div ref={menu} role="menu" aria-label="Add a message here" style={style} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={spring} className="absolute z-40 flex w-[300px] flex-wrap justify-center gap-2 rounded-[24px] bg-solid p-4 shadow-[0_18px_60px_rgba(0,0,0,0.3)] ring-1 ring-ink/10">
      {split ? (
        <>
          <b className="basis-full text-center text-[14px] font-semibold">What decides the branch?</b>
          {branches.map((k) => <button key={k} type="button" role="menuitem" className="btn basis-full" onClick={() => onBranch(k)}>{BRANCHES[k]}</button>)}
        </>
      ) : (
        <>
          {branches.length > 0 && <button type="button" role="menuitem" className="btn-primary basis-full" onClick={() => setSplit(true)}>Add branch</button>}
          {types.map((t) => <button key={t} type="button" role="menuitem" title={STEP_INFO[t].help} className="btn btn-sm" onClick={() => onPick(t)}>{STEP_INFO[t].icon} {STEP_INFO[t].label}</button>)}
        </>
      )}
    </motion.div>,
    document.body,
  );
}
