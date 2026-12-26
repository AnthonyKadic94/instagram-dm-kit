"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { nudge } from "@/lib/nudge";
import { LinkButton } from "./nav";

/** iOS switch that flips instantly and saves in the background (optimistic). */
export function LiveToggle({ active, action, label = "Live", bare, first, href }: { /** Only the switch, no word. */ bare?: boolean; active: boolean; action: (next: boolean) => Promise<string | null>; label?: string; /** What has to happen before it can be turned on. */ first?: string; /** Where to do that. */ href?: string }) {
  const [on, setOn] = useOptimistic(active);
  const [pending, start] = useTransition();
  const [tried, setTried] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const blocked = tried && !!first && !on;
  return (
    <span className="flex shrink-0 flex-col items-end gap-1.5">
      <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-muted">
        {pending ? <span className="spinner h-3 w-3" /> : null}
        {!bare && (on ? <span className="text-ink">{label}</span> : "Off")}
        <input
          ref={box}
          type="checkbox"
          role="switch"
          className={`switch ${blocked ? "!bg-red" : ""}`}
          checked={on}
          aria-label={label}
          onChange={(e) => {
            const next = e.target.checked;
            if (next && first) {
              setTried(true);
              return nudge(box.current);
            }
            start(async () => {
              setOn(next);
              const problem = await action(next);
              if (problem) alert(problem);
            });
          }}
        />
      </label>
      {blocked && <span role="alert" className="text-[13px] font-medium text-red">{href ? <LinkButton href={href} className="underline underline-offset-2">{first}</LinkButton> : first}</span>}
    </span>
  );
}
