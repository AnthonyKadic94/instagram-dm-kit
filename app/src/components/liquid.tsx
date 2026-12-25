"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { animate, type AnimationPlaybackControls } from "framer-motion";

type Edges = [top: number, right: number, bottom: number, left: number];
const FRONT = { type: "spring", stiffness: 560, damping: 40 } as const; // the side that leads
const BACK = { type: "spring", stiffness: 190, damping: 23 } as const; // the side that catches up
const useMeasure = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The highlight behind the chosen item of a menu. Like a drop of liquid: the front edge shoots to the new
 * item, the pill stretches and gets a little thinner, then the back edge catches up.
 * Put it first in a `relative` container and give the chosen item data-liquid="on" plus a <LiquidStart/>.
 */
export function LiquidPill({ active, className = "bg-ink" }: { active: string | null; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const now = useRef<Edges | null>(null);
  const goal = useRef<Edges | null>(null);
  const running = useRef<AnimationPlaybackControls[]>([]);

  useMeasure(() => {
    const pill = ref.current;
    const box = pill?.parentElement;
    if (!pill || !box) return;

    const measure = (): Edges | null => {
      const item = box.querySelector<HTMLElement>('[data-liquid="on"]');
      if (!item) return null;
      return [item.offsetTop, box.clientWidth - item.offsetLeft - item.offsetWidth, box.clientHeight - item.offsetTop - item.offsetHeight, item.offsetLeft];
    };
    const draw = () => {
      if (!now.current || !goal.current) return;
      const [t, r, b, l] = now.current;
      const wide = box.clientWidth - r - l;
      const rest = box.clientWidth - goal.current[1] - goal.current[3];
      const thin = Math.max(0, Math.min((box.clientHeight - t - b) * 0.16, (wide - rest) * 0.07)); // stretched = thinner
      pill.style.clipPath = `inset(${t + thin}px ${r}px ${b + thin}px ${l}px round 999px)`;
    };
    const stop = () => {
      running.current.forEach((a) => a.stop());
      running.current = [];
    };
    const place = (slide: boolean) => {
      const to = measure();
      box.toggleAttribute("data-liquid-ready", !!to);
      if (!to) {
        stop();
        now.current = goal.current = null;
        return;
      }
      if (goal.current?.every((v, i) => Math.abs(v - to[i]) < 0.5)) return;
      const from = now.current;
      goal.current = to;
      stop();
      if (!from || !slide || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        now.current = to;
        return draw();
      }
      const right = to[3] + (box.clientWidth - to[1]) > from[3] + (box.clientWidth - from[1]); // which way the middle moves
      const spring = [BACK, right ? FRONT : BACK, BACK, right ? BACK : FRONT];
      running.current = to.map((v, i) => animate(from[i], v, { ...spring[i], onUpdate: (x) => { if (now.current) now.current[i] = x; draw(); } }));
      now.current = [...from];
    };

    place(true);
    const resized = new ResizeObserver(() => place(false));
    resized.observe(box);
    return () => resized.disconnect();
  }, [active]);

  useEffect(() => () => running.current.forEach((a) => a.stop()), []);
  return <span ref={ref} aria-hidden className={`liquid-pill pointer-events-none absolute inset-0 ${className}`} />;
}

/** The highlight before the page's script has started; after that the liquid pill takes over. */
export function LiquidStart({ className = "bg-ink" }: { className?: string }) {
  return <span aria-hidden className={`liquid-start absolute inset-0 rounded-full ${className}`} />;
}
