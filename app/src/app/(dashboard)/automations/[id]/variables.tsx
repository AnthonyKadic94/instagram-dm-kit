"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export type Variable = { code: string; label: string };
type Field = HTMLTextAreaElement | HTMLInputElement;

/** Around text fields marked with data-fill: the Variables pill inside writes in the one you typed in last. */
export const FILL_AREA = { "data-fill-area": "" };

/** One pill. Tap it to see the variables; tap one to put its code in your text, where the cursor was. */
export function Variables({ options }: { options: Variable[] }) {
  const root = useRef<HTMLDivElement>(null);
  const last = useRef<Field | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const area = root.current?.closest<HTMLElement>("[data-fill-area]");
    const remember = (e: FocusEvent) => {
      if ((e.target as HTMLElement).matches("[data-fill]")) last.current = e.target as Field;
    };
    area?.addEventListener("focusin", remember);
    return () => area?.removeEventListener("focusin", remember);
  }, []);

  function insert(code: string) {
    const area = root.current?.closest<HTMLElement>("[data-fill-area]");
    const now = document.activeElement;
    const typed = now?.matches("[data-fill]") && area?.contains(now) ? (now as Field) : last.current?.isConnected ? last.current : null;
    const el = typed ?? area?.querySelector<Field>("[data-fill]");
    if (!el) return;
    const from = typed ? (el.selectionStart ?? el.value.length) : el.value.length;
    const to = typed ? (el.selectionEnd ?? from) : from;
    const before = /[\p{L}\p{N},.!?:;}]$/u.test(el.value.slice(0, from)) ? " " : "";
    const after = /^[\p{L}\p{N}{]/u.test(el.value.slice(to)) ? " " : "";
    const text = `${before}{${code}}${after}`;
    el.focus({ preventScroll: true });
    el.setSelectionRange(from, to);
    // Counts as typing, so undo (Cmd+Z) takes it out again. Browsers that refuse get the plain way.
    if (!document.execCommand("insertText", false, text)) {
      el.setRangeText(text, from, to, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  return (
    <div ref={root}>
      {/* mousedown would take the cursor out of the text */}
      <button type="button" aria-expanded={open} className="btn btn-sm gap-1.5" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <span aria-hidden className="text-muted">{"{ }"}</span>
        Variables
        <svg viewBox="0 0 24 24" className={`h-3.5 w-3.5 transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ height: { type: "spring", stiffness: 260, damping: 30 }, opacity: { duration: 0.2 } }} className="overflow-hidden">
            <div role="group" aria-label="Put in your text" className="flex flex-wrap gap-2 pt-2">
              {options.map((v) => (
                <button key={v.code} type="button" title={`Puts {${v.code}} in your text`} className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(v.code)}>{v.label}</button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
