"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Exit = { href: string } | "back";

/**
 * Stops every way out of the page while there are unsaved changes: links and the dock, the browser's or
 * phone's back button/swipe, and closing or reloading the tab (there the browser shows its own warning).
 */
export function useUnsavedGuard(dirty: boolean) {
  const [exit, setExit] = useState<Exit | null>(null);
  const router = useRouter();
  const live = useRef(dirty);
  const armed = useRef(false); // an extra history entry sits on top, so "back" first lands here
  const leaving = useRef(false);

  useEffect(() => {
    live.current = dirty;
    if (!dirty) return;
    if (!armed.current) {
      history.pushState(null, "", location.href);
      armed.current = true;
    }
    const warn = (e: BeforeUnloadEvent) => { if (!leaving.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!live.current || leaving.current || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a");
      if (!link?.href || link.target === "_blank" || link.origin !== location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      setExit({ href: link.pathname + link.search });
    };
    const onBack = () => {
      if (leaving.current || !armed.current) return;
      if (live.current) {
        history.pushState(null, "", location.href);
        setExit("back");
      } else {
        armed.current = false; // everything is saved: skip the extra entry
        history.back();
      }
    };
    window.addEventListener("click", onClick, true); // capture: before the link itself reacts
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onBack);
    };
  }, []);

  // The question has to be on top: close the menu of the phone (MenuButton in nav.tsx).
  useEffect(() => { if (exit) dispatchEvent(new Event("close-menu")); }, [exit]);

  const leave = (to: Exit) => {
    leaving.current = true;
    setExit(null);
    if (to !== "back" && to.href.startsWith("/api/")) return location.assign(to.href); // another Instagram account: the whole app loads again
    if (to !== "back") return router.replace(to.href); // replaces the extra entry
    const here = location.pathname;
    history.go(-2);
    setTimeout(() => location.pathname === here && router.replace("/automations"), 500); // opened directly: nothing to go back to
  };
  /** After the first save of a new automation: swap /automations/new for its own address. */
  const moveTo = (href: string) => {
    leaving.current = true;
    if (!armed.current) return router.replace(href);
    window.addEventListener("popstate", () => router.replace(href), { once: true });
    history.back();
  };
  return { exit, stay: () => setExit(null), leave, moveTo };
}

/** Tracks whether there is something to save. begin() is called when saving starts; its result marks that version as saved. */
export function useEdits() {
  const [saved, setSaved] = useState(true);
  const count = useRef(0);
  const changed = () => {
    count.current++;
    setSaved(false);
  };
  const begin = () => {
    const version = count.current;
    return () => count.current === version && setSaved(true); // typed on while saving: still unsaved
  };
  return { saved, changed, begin };
}
