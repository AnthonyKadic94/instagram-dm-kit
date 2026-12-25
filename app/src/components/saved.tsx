"use client";

import { useEffect, useState, useTransition } from "react";

/** Check mark that draws itself: first the circle closes, then the tick. */
export function DrawnCheck({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <circle cx="12" cy="12" r="9.5" pathLength={1} className="draw" transform="rotate(-90 12 12)" />
      <path d="M7.8 12.4l2.9 2.9 5.6-6" pathLength={1} className="draw [animation-delay:0.28s]" />
    </svg>
  );
}

/**
 * Form that says what happened: "Saving…", then "Saved" with the drawn check, or the reason it failed.
 * The action returns an error text, or null when it worked. After an error the typed text stays.
 */
export function SaveForm({ action, label = "Save", justSaved = false, canSave = true, className, children }: { action: (data: FormData) => Promise<string | null>; label?: string; /** The page opened right after saving. */ justSaved?: boolean; canSave?: boolean; className?: string; children: React.ReactNode }) {
  const [state, setState] = useState<{ saved: boolean; error: string | null }>({ saved: justSaved, error: null });
  const [busy, start] = useTransition();
  useEffect(() => {
    if (!state.saved) return;
    const t = setTimeout(() => setState((s) => ({ ...s, saved: false })), 2200);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        start(async () => {
          const error = await action(data);
          setState({ saved: !error, error });
        });
      }}
    >
      {children}
      {state.error && <p role="alert" className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">Not saved: {state.error}</p>}
      {canSave && (
        <button type="submit" disabled={busy} aria-live="polite" className={`${state.saved && !busy ? "btn-save saved-pulse" : "btn-primary"} min-w-[104px]`}>
          {busy ? <><span className="spinner" /> Saving…</> : state.saved ? <><DrawnCheck /> Saved</> : label}
        </button>
      )}
    </form>
  );
}
