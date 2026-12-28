"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

const useMeasure = typeof window === "undefined" ? useEffect : useLayoutEffect;
let shared = new Set<string>(); // cards of the page before this one that can turn into a card here (components/morph.tsx)
let opened = false; // the very first page fades in with CSS (globals.css), before this script runs

/**
 * Cards glide in the first time they come on the screen. Nothing is hidden beforehand, so without this script
 * (or with "less movement" on) every card is simply there.
 */
export function CardsIn({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useMeasure(() => {
    const root = box.current;
    if (!root) return;
    const before = shared;
    const from = [...root.querySelectorAll<HTMLElement>("[data-shared]")];
    const mark = () => { shared = new Set([...root.querySelectorAll<HTMLElement>("[data-shared]")].map((c) => c.dataset.shared!)); };
    // Back from a results page: show the card it belongs to, so it can shrink into its place.
    if (before.size === 1 && from.length > 1) from.find((c) => before.has(c.dataset.shared!))?.scrollIntoView({ block: "center", behavior: "instant" });
    const first = !opened;
    opened = true;
    const calmDown = () => { if (first) document.documentElement.setAttribute("data-opened", ""); };
    const calm = setTimeout(calmDown, 500);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => { mark(); clearTimeout(calm); calmDown(); };
    const kept = from.filter((c) => before.has(c.dataset.shared!)); // these grow or shrink instead
    const done = new WeakSet<Element>(kept);
    const show = (cards: Element[]) => cards.forEach((c, i) => {
      done.add(c);
      io.unobserve(c);
      const glide = c.animate([{ opacity: 0, transform: "translateY(26px) scale(0.975)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: Math.min(i, 6) * 45, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "backwards" });
      // The browser shows nothing while it prepares a page change; on a page with many pictures that takes longer than
      // the glide itself. So wait for the first frame that is really shown (or 1.5 s, should no frame come).
      glide.pause();
      const go = () => { clearTimeout(late); if (glide.playState === "paused") glide.play(); };
      const late = setTimeout(go, 1500);
      requestAnimationFrame(go);
    });
    // Pictures that arrive later fade in instead of popping up.
    const arrived = (e: Event) => {
      const img = e.target;
      if (img instanceof HTMLImageElement && !kept.some((c) => c.contains(img))) img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "ease-out" });
    };
    root.addEventListener("load", arrived, true); // "load" doesn't bubble
    const io = new IntersectionObserver((list) => show(list.filter((e) => e.isIntersecting && !done.has(e.target)).map((e) => e.target)));
    const look = (skip = false) => {
      const now: Element[] = [];
      for (const c of root.querySelectorAll(".card:not(a)")) {
        if (done.has(c) || c.parentElement?.closest(".card, [data-in-topic]")) continue; // a topic in Settings already slides open
        const r = c.getBoundingClientRect();
        if (r.height && r.top < innerHeight && r.bottom > 0) now.push(c);
        else io.observe(c);
      }
      if (skip) now.forEach((c) => done.add(c));
      else show(now); // before the first paint, so they don't flash
    };
    look(first || "swipe" in document.documentElement.dataset); // a page that slides in arrives with its cards in place
    // Parts that arrive later, such as the funnel.
    const later = new MutationObserver(() => look());
    later.observe(root, { childList: true, subtree: true });
    return () => {
      mark();
      clearTimeout(calm);
      calmDown();
      io.disconnect();
      root.removeEventListener("load", arrived, true);
      later.disconnect();
    };
  }, []);
  return <div ref={box}>{children}</div>;
}
