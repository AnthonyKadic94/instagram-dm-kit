"use client";

import { useEffect, useId, useState } from "react";

/** What is open. Saving makes the whole page again, and then the topic you were in has to be open still. Forgotten when you leave Settings. */
const opened = new Map<string, boolean>();

/**
 * A topic in Settings: one line until it is tapped, then its cards come out under it, a bit to the right. The other topics stay where they are.
 * `parts` are the names after the # of links that lead here, such as /settings#email: those open the topic and go to that card.
 */
export function Topic({ id, title, text, mark, parts = [], start = false, children }: { id: string; title: string; text: string; mark?: React.ReactNode; parts?: string[]; start?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => opened.get(id) || start);
  useEffect(() => { opened.set(id, open); }, [id, open]);
  useEffect(() => () => void setTimeout(() => { if (location.pathname !== "/settings") opened.clear(); }, 0), []);
  const inside = useId(), names = parts.join();
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const show = (name: string) => {
      if (!name || !names.split(",").includes(name)) return;
      setOpen(true);
      timers.push(setTimeout(() => document.getElementById(name)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), 330)); // when it is open
    };
    const here = () => show(location.hash.slice(1));
    // A link on this page itself: Next.js changes the address without telling the page.
    const tapped = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href*="#"]');
      if (a && a.origin === location.origin && a.pathname === location.pathname) show(a.hash.slice(1));
    };
    timers = [setTimeout(here, 0)];
    window.addEventListener("hashchange", here);
    document.addEventListener("click", tapped, true);
    return () => { timers.forEach(clearTimeout); window.removeEventListener("hashchange", here); document.removeEventListener("click", tapped, true); };
  }, [names]);
  return (
    <section data-topic={id}>
      <button type="button" aria-expanded={open} aria-controls={inside} className="card flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left transition active:scale-[0.99]" onClick={() => setOpen(!open)}>
        <span className="min-w-0 flex-1">
          <b className="card-title block">{title}</b>
          <span className="mt-0.5 block text-[14px] text-muted">{text}</span>
        </span>
        {mark}
        <svg aria-hidden viewBox="0 0 24 24" className={`h-5 w-5 shrink-0 text-muted transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div id={inside} inert={!open} className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="-mx-5 min-h-0 overflow-hidden px-5"><div data-in-topic className="space-y-3 pb-3 pl-4 pt-3 md:pl-8">{children}</div></div>
      </div>
    </section>
  );
}
