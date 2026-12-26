"use client";

import { useOptimistic, useTransition } from "react";
import { setHide } from "@/app/(dashboard)/actions";

/** Hides names, emails, messages and private addresses on this device, for filming the screen. */
export function HideSwitch({ on }: { on: boolean }) {
  const [current, setCurrent] = useOptimistic(on);
  const [, start] = useTransition();
  const show = (v: boolean) => { document.documentElement.toggleAttribute("data-hide", v); };
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 text-[15px]">
      <span>
        <h2 className="card-title">Hide sensitive data</h2>
        <span className="mt-1 block text-[13px] text-muted">For filming your screen. Covers names, photos, emails, messages and private links in the whole app. Inbox and Contacts then get a button to show it.</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={current}
        onChange={(e) => {
          const next = e.target.checked;
          show(next);
          start(async () => {
            setCurrent(next);
            try {
              await setHide(next);
            } catch {
              show(on);
              alert("This couldn't be saved. Check your internet connection and try again.");
            }
          });
        }}
      />
    </label>
  );
}
