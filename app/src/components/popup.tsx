"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { spring } from "./nav";

const never = () => () => {};

/** Pop-up in the middle of the screen. Tapping outside it or pressing Escape cancels. */
export function Popup({ open, title, text, onCancel, children, body }: { open: boolean; title: string; text: React.ReactNode; onCancel: () => void; children: React.ReactNode; /** Longer content between the text and the buttons; makes the pop-up wider and scrollable. */ body?: React.ReactNode }) {
  // Not in the first drawing: a pop-up that is open right away has to match what the server sent.
  const ready = useSyncExternalStore(never, () => true, () => false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onCancel]);
  if (!ready) return null;
  // Straight into <body>: inside the page it would end up underneath the dock.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid grid-cols-[minmax(0,1fr)] place-items-center bg-scrim p-5 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={onCancel}>
          <motion.div role="alertdialog" aria-modal="true" aria-label={title} className={`flex max-h-[86dvh] w-full flex-col rounded-[28px] bg-solid p-6 ${body ? "max-w-xl" : "max-w-sm"} shadow-[0_24px_80px_rgba(20,21,23,0.3)]`} initial={{ scale: 0.92, y: 12 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }} transition={spring} onClick={(e) => e.stopPropagation()}>
            <h2 className="card-title">{title}</h2>
            <p className="mt-1 text-[15px] text-muted">{text}</p>
            {body && <div key={title} className="-mx-2 mt-4 min-h-0 overflow-y-auto px-2">{body}</div>}
            <div className="mt-5 flex shrink-0 flex-col gap-2 [&>button]:py-3">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
