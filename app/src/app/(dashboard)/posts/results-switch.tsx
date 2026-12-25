"use client";

import { useState } from "react";

/** Page header with the "Automation results" switch (off by default). Anything inside <Results> follows it. */
export function ResultsSwitch({ children }: { children: React.ReactNode }) {
  const [on, setOn] = useState(false);
  return (
    <div data-results={on ? "on" : "off"} className="group/results space-y-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-3 sm:gap-x-4">
        <h1 className="page-title">Posts & Reels</h1>
        <label className="flex cursor-pointer items-center gap-2 rounded-full bg-tint/60 py-1 pl-3 pr-1 sm:gap-2.5 sm:py-1.5 sm:pl-4 sm:pr-1.5 text-[14px] font-medium">
          <span><span className="hidden sm:inline">Automation results</span><span className="sm:hidden">Results</span></span>
          <input type="checkbox" role="switch" aria-label="Automation results" checked={on} onChange={(e) => setOn(e.target.checked)} className="switch" />
        </label>
      </div>
      {children}
    </div>
  );
}

/** Slides open when the switch is on. */
export function Results({ children }: { children: React.ReactNode }) {
  return (
    <div className="invisible grid grid-rows-[0fr] opacity-0 transition-all duration-300 group-data-[results=on]/results:visible group-data-[results=on]/results:grid-rows-[1fr] group-data-[results=on]/results:opacity-100 motion-reduce:transition-none">
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
