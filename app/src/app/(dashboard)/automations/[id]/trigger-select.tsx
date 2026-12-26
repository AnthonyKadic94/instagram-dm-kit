"use client";

import { useEffect, useRef, useState } from "react";
import type { Trigger } from "@/lib/types";

const OPTIONS: { id: Trigger; label: string; short: string; help?: string }[] = [
  { id: "comment", label: "comments on a post or reel", short: "comments" },
  { id: "dm_keyword", label: "sends you a DM", short: "sends a DM" },
  { id: "story_reply", label: "replies to a story", short: "replies to a story", help: "Any story, or one you choose" },
  { id: "ref_link", label: "opens your DM link", short: "opens your DM link", help: "A link for your bio that opens a chat with you" },
];

/** What starts the automation: one line, and the list with ticks only while it is open. */
export function TriggerSelect({ value, onPick }: { value: Trigger[]; onPick: (t: Trigger) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [open]);
  const chosen = OPTIONS.filter((o) => value.includes(o.id));
  const text = chosen.length === 1 ? chosen[0].label : `${chosen.slice(0, -1).map((o) => o.short).join(", ")} or ${chosen.at(-1)?.short}`;
  return (
    <div ref={box} className="relative self-start" onBlur={(e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <span className="label" id="starts">When someone…</span>
      <button ref={button} type="button" aria-expanded={open} aria-controls="starts-list" aria-labelledby="starts starts-now" className="input flex min-h-11 !py-1.5 items-center justify-between gap-2 text-left" onClick={() => setOpen(!open)}>
        <span id="starts-now">{text}</span>
        <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div id="starts-list" role="group" aria-labelledby="starts" className="fade-in absolute left-0 top-full z-30 mt-2 w-full min-w-[290px] rounded-[20px] bg-solid p-2 shadow-[0_18px_60px_rgba(0,0,0,0.3)] ring-1 ring-ink/10">
          {OPTIONS.map((o) => (
            <label key={o.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-3 py-1.5 text-[15px] font-medium hover:bg-fill">
              <input type="checkbox" className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-ink" checked={value.includes(o.id)} onChange={() => onPick(o.id)} />
              <span>{o.label}{o.help && <span className="block text-[13px] font-normal text-muted">{o.help}</span>}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
