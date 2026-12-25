"use client";

import { useEffect, useRef, useState } from "react";

const HOLD_MS = 1100;

/** Works only when it is held down until the bar is full. Letting go early drains it again, so nothing happens by accident. */
export function HoldButton({ onHold, busy, busyText = "Deleting…", children }: { onHold: () => void; busy?: boolean; busyText?: string; children: React.ReactNode }) {
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viaKeyboard = useRef(false);

  const cancel = (early = true) => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
    if (early) setHint(true);
  };
  const begin = () => {
    if (busy || timer.current) return;
    setHint(false);
    setHolding(true);
    timer.current = setTimeout(() => {
      cancel(false);
      onHold();
    }, HOLD_MS);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  return (
    <button
      type="button"
      disabled={busy}
      className="btn-delete relative touch-none overflow-hidden [-webkit-touch-callout:none]"
      onPointerDown={(e) => { if (!e.button) begin(); }}
      onPointerUp={() => cancel()}
      onPointerLeave={() => cancel()}
      onPointerCancel={() => cancel()}
      onContextMenu={(e) => e.preventDefault()}
      onBlur={() => cancel()}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        viaKeyboard.current = true;
        if (!e.repeat) begin();
      }}
      onKeyUp={() => cancel()}
      onClick={(e) => {
        // A screen reader "clicks" without holding: ask instead.
        if (e.detail === 0 && !viaKeyboard.current && confirm("Delete this? You can't undo it.")) onHold();
        viaKeyboard.current = false;
      }}
    >
      <span aria-hidden className="absolute inset-0 origin-left bg-black/30" style={{ transform: `scaleX(${holding || busy ? 1 : 0})`, transition: `transform ${holding ? `${HOLD_MS}ms linear` : "260ms ease-out"}` }} />
      <span className="relative inline-flex items-center gap-1.5" aria-live="polite">
        {busy ? <><span className="spinner" /> {busyText}</> : holding ? "Keep holding…" : hint ? "Hold a bit longer" : children}
      </span>
    </button>
  );
}
