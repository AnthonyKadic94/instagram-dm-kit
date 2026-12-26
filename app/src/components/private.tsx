"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";

/**
 * "Hide sensitive data" (Settings). Everything marked with the class `private` gets a solid bar (globals.css) while
 * <html data-hide> is set, except inside a RevealArea whose <Eye /> was tapped. The eyes only show in that mode.
 * Inbox and Contacts have no eyes: one RevealButton at the top of the page (RevealPage) shows or hides everything.
 */
const Reveal = createContext<{ shown: boolean; flip: () => void }>({ shown: false, flip: () => {} });

export function RevealArea({ as: Tag = "div", className, children }: { as?: "div" | "tr"; className?: string; children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <Reveal value={{ shown, flip: () => setShown((s) => !s) }}>
      <Tag className={className} data-shown={shown ? "" : undefined}>{children}</Tag>
    </Reveal>
  );
}

let everything = false;
const listeners = new Set<() => void>();
const showAll = (on: boolean) => { everything = on; listeners.forEach((l) => l()); };
const listen = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
const useShowAll = () => useSyncExternalStore(listen, () => everything, () => false);

/** A page of Inbox or Contacts. What you show there stays shown between those pages; anywhere else, or after a reload, it is hidden again. */
export function RevealPage({ className, children }: { className?: string; children: React.ReactNode }) {
  const shown = useShowAll();
  useEffect(() => () => void setTimeout(() => /^\/(inbox|contacts)(\/|$)/.test(location.pathname) || showAll(false), 0), []);
  return <div className={className} data-shown={shown ? "" : undefined}>{children}</div>;
}

/** Shows or hides everything on a RevealPage. Only there while "Hide sensitive data" is on. */
export function RevealButton({ className = "", small }: { className?: string; /** Only the icon. */ small?: boolean }) {
  const shown = useShowAll();
  return (
    <button type="button" aria-label={shown ? "Hide sensitive data" : "Show sensitive data"} aria-pressed={shown} className={`private-all btn shrink-0 ${small ? "h-9 w-9 !p-0" : "btn-sm bg-tint/60"} ${className}`} onClick={() => showAll(!shown)}>
      <EyeIcon shown={shown} />
      {!small && (shown ? "Hide data" : "Show data")}
    </button>
  );
}

const EyeIcon = ({ shown }: { shown: boolean }) => (
  <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" />{!shown && <path d="M4 20L20 4" />}
  </svg>
);

/** Not a <button>: it also sits inside rows that are links. */
export function Eye({ className = "" }: { className?: string }) {
  const { shown, flip } = useContext(Reveal);
  const tap = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    flip();
  };
  return (
    <span role="button" tabIndex={0} aria-label={shown ? "Hide this again" : "Show this"} aria-pressed={shown} className={`private-eye ${className}`} onClick={tap} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && tap(e)}>
      <EyeIcon shown={shown} />
    </span>
  );
}

/** One hidden value with its own eye. */
export function Private({ className = "", children }: { className?: string; children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <Reveal value={{ shown, flip: () => setShown((s) => !s) }}>
      <span data-shown={shown ? "" : undefined}><span className={`private ${className}`}>{children}</span><Eye className="ml-1.5" /></span>
    </Reveal>
  );
}
