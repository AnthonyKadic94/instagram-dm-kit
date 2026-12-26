"use client";

import { useId, useState } from "react";

/** A card that is one line until it is tapped: for what people rarely need in full. */
export function Fold({ mark, title, detail, join = " · ", tour, start = false, children, className = "" }: { mark?: React.ReactNode; title: string; detail?: React.ReactNode; /** What stands between the title and the detail. */ join?: string; /** Name for the tour (tour.tsx). */ tour?: string; /** Open from the start. */ start?: boolean; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(start);
  const id = useId();
  return (
    <section data-tour={tour} className={`card overflow-hidden ${className}`}>
      <button type="button" aria-expanded={open} aria-controls={id} className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left transition active:bg-fill" onClick={() => setOpen(!open)}>
        {mark}
        <span className="min-w-0 flex-1 truncate"><b className="card-title">{title}</b>{detail && <span className="text-[14px] text-muted">{join}{detail}</span>}</span>
        <svg aria-hidden viewBox="0 0 24 24" className={`h-5 w-5 shrink-0 text-muted transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div id={id} inert={!open} className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="min-h-0 overflow-hidden"><div className="px-5 pb-5 pt-1">{children}</div></div>
      </div>
    </section>
  );
}
