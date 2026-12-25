"use client";

import { useOptimistic, useTransition } from "react";

/** iOS switch that flips instantly and saves in the background (optimistic). */
export function LiveToggle({ active, action, label = "Live", bare }: { /** Only the switch, no word. */ bare?: boolean; active: boolean; action: (next: boolean) => Promise<string | null>; label?: string }) {
  const [on, setOn] = useOptimistic(active);
  const [pending, start] = useTransition();
  return (
    <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[13px] font-medium text-muted">
      {pending ? <span className="spinner h-3 w-3" /> : null}
      {!bare && (on ? <span className="text-ink">{label}</span> : "Off")}
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={on}
        aria-label={label}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            setOn(next);
            const problem = await action(next);
            if (problem) alert(problem);
          });
        }}
      />
    </label>
  );
}
