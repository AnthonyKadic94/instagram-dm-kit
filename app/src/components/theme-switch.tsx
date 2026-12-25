"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { inkDrop, warmInk } from "@/lib/ink";
import type { Theme } from "@/lib/theme";

/**
 * Dark theme on/off. The new colours spread from the switch like a drop of ink; pressing again halfway makes the drop flow
 * back. The choice is saved for this device once everything has come to rest.
 */
export function ThemeSwitch({ theme, colors }: { theme: Theme; /** Colour of the browser bar in each theme. */ colors: Record<Theme, string> }) {
  const [current, setCurrent] = useState(theme);
  const wanted = useRef(theme);
  const saved = useRef(theme);
  // This page can be a copy from just before the last change: what is on the screen counts.
  useLayoutEffect(() => {
    const seen: Theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    wanted.current = saved.current = seen;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrent(seen);
  }, []);
  // Once Settings has slid in, get the animation ready in the background.
  useEffect(() => {
    const t = setTimeout(warmInk, 900);
    return () => clearTimeout(t);
  }, []);
  const show = (t: Theme) => {
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors[t]);
  };
  const choose = async (next: Theme, from: DOMRect) => {
    const before: Theme = next === "dark" ? "light" : "dark";
    wanted.current = next;
    setCurrent(next);
    await inkDrop({ x: from.left + from.width / 2, y: from.top + from.height / 2 }, () => show(next), () => show(before));
    if (wanted.current !== next || saved.current === next) return; // pressed again, or back where it started
    const old = saved.current;
    saved.current = next;
    const ok = await fetch("/api/theme", { method: "POST", body: next }).then((r) => r.ok, () => false);
    if (ok || wanted.current !== next) return;
    wanted.current = saved.current = old;
    setCurrent(old);
    show(old);
    alert("The theme couldn't be saved. Check your internet connection and try again.");
  };
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 text-[15px]">
      <span>
        Dark theme
        <span className="block text-[13px] text-muted">Off is the day theme. Saved on this device.</span>
      </span>
      <input type="checkbox" role="switch" className="switch" checked={current === "dark"} onChange={(e) => choose(e.target.checked ? "dark" : "light", e.target.getBoundingClientRect())} />
    </label>
  );
}
