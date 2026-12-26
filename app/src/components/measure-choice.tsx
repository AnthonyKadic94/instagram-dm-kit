"use client";

import { useState, useTransition } from "react";
import { setMeasures } from "@/app/(dashboard)/actions";
import { cleanMeasures, MEASURES, type Measure } from "@/lib/activity-shape";

/** What the Overview shows. Changes at once and saves behind the scenes. */
export function useMeasures(saved: Measure[]) {
  const [chosen, setChosen] = useState(saved);
  const [, start] = useTransition();
  const choose = (next: Measure[]) => {
    const old = chosen;
    setChosen(next);
    start(async () => {
      const problem = await setMeasures(next).catch(() => "offline");
      if (!problem) return;
      setChosen(old);
      alert("This couldn't be saved. Check your internet connection and try again.");
    });
  };
  return [chosen, choose] as const;
}

/** One switch per thing the app can count. The last one that is on stays on. */
export function MeasureList({ chosen, choose }: { chosen: Measure[]; choose: (next: Measure[]) => void }) {
  return (
    <ul className="grid gap-x-8 sm:grid-cols-2">
      {MEASURES.map((m) => {
        const on = chosen.includes(m.key);
        return (
          <li key={m.key}>
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-2 text-[15px]">
              <span>{m.label}<span className="block text-[13px] leading-snug text-muted">{m.about}</span></span>
              <input type="checkbox" role="switch" className="switch disabled:opacity-50" checked={on} disabled={on && chosen.length === 1} onChange={() => choose(cleanMeasures(on ? chosen.filter((k) => k !== m.key) : [...chosen, m.key]))} />
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function MeasureSettings({ saved }: { saved: Measure[] }) {
  const [chosen, choose] = useMeasures(saved);
  return <MeasureList chosen={chosen} choose={choose} />;
}
