"use client";

import { useState } from "react";
import { Chart } from "./activity";
import { stageColor } from "./funnel-ribbon";

export type Measure = { key: string; label: string; sub?: string; perDay: number[] };

/** Overview: the numbers of this period, with the days of the chosen one next to it. */
export function OverviewActivity({ days, measures }: { days: string[]; measures: Measure[] }) {
  const [key, setKey] = useState(measures[0].key);
  const at = Math.max(0, measures.findIndex((m) => m.key === key));
  const now = measures[at];
  const total = (m: Measure) => m.perDay.reduce((a, b) => a + b, 0);
  return (
    <div className="grid gap-5 md:grid-cols-[190px_minmax(0,1fr)] md:gap-6">
      <div role="group" aria-label="What to show in the chart" className="grid grid-cols-3 content-start gap-1.5 md:grid-cols-1">
        {measures.map((m, i) => (
          <button key={m.key} type="button" aria-pressed={i === at} onClick={() => setKey(m.key)} className={`cursor-pointer rounded-2xl px-2.5 py-2.5 text-left transition active:scale-[0.98] md:px-4 ${i === at ? "bg-fill" : "hover:bg-fill/60"}`}>
            <span className="num block text-[24px] font-bold leading-none tracking-[-0.02em]">{total(m).toLocaleString("en")}</span>
            <span className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium leading-tight text-muted">
              <i aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: stageColor(i, measures.length) }} />{m.label}
            </span>
            {m.sub && <span className="mt-0.5 hidden text-[12px] text-muted md:block">{m.sub}</span>}
          </button>
        ))}
      </div>
      {total(now)
        ? <Chart key={`${now.key} ${days.length}`} range={days.length > 31 ? "quarter" : "month"} days={days} rows={[{ label: now.label, values: now.perDay }]} totals={now.perDay} color={stageColor(at, measures.length)} />
        : <p className="inset grid min-h-[120px] place-items-center p-4 text-center text-[14px] text-muted">Nothing here in the last {days.length} days.</p>}
    </div>
  );
}
