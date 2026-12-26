"use client";

import { useLayoutEffect, useState, useTransition } from "react";
import { setMenu } from "@/app/(dashboard)/actions";
import { menuPlace, moveMenu } from "@/lib/move-menu";
import type { MenuPlace } from "@/lib/theme";
import { Segmented } from "./segmented";

/** Where the menu is on this device: at the bottom, or on the left (laptop) / behind a button at the top right (phone). */
export function MenuChoice({ place }: { place: MenuPlace }) {
  const [current, setCurrent] = useState(place);
  const [, start] = useTransition();
  // This page can be a copy from just before the last change: what is on the screen counts.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(() => setCurrent(menuPlace()), []);
  const choose = (next: MenuPlace) => {
    const old = current;
    if (next === old) return;
    setCurrent(next);
    start(async () => {
      await moveMenu(next); // first the movement: saving loads the page again
      if (menuPlace() !== next) return; // pressed again on the way
      try {
        await setMenu(next);
      } catch {
        setCurrent(old);
        void moveMenu(old);
        alert("This couldn't be saved. Check your internet connection and try again.");
      }
    });
  };
  return (
    <div className="flex items-center justify-between gap-4 text-[15px]">
      <span>
        Menu
        <span className="block text-[13px] text-muted">Saved on this device.</span>
      </span>
      <span className="shrink-0">
        <Segmented
          label="Menu"
          value={current}
          onChange={choose}
          options={[
            { id: "bottom", label: "Bottom" },
            { id: "side", label: <><span className="md:hidden">Top right</span><span className="max-md:hidden">Left</span></> },
          ]}
        />
      </span>
    </div>
  );
}
