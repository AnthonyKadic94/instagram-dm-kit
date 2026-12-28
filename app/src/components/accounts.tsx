"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { accountPicture } from "@/lib/account-picture";
import { Avatar } from "./avatar";
import { Popup } from "./popup";

export type AccountName = { id: number; name: string };
const COOKIE = "ig_account"; // same as in lib/accounts.ts
const CHANNEL = "ig-account";

/** The same part of the app, for the other account. A plain link: the whole app loads again, so nothing of this account stays behind. */
const switchTo = (id: number, path: string) => `/api/account?to=${id}&next=/${path.split("/")[1] || ""}`;

/** The Instagram account you are looking at, and the others. `top` is the header, `side` the menu on the left. */
export function AccountMenu({ list, current, place }: { list: AccountName[]; current: number; place: "top" | "side" }) {
  const [at, setAt] = useState<{ left?: number; right?: number; top: number } | null>(null);
  const path = usePathname();
  const button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); button.current?.focus(); } };
    window.addEventListener("pointerdown", away);
    window.addEventListener("focusin", away);
    window.addEventListener("keydown", esc);
    window.addEventListener("resize", close);
    box.current?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("focusin", away); window.removeEventListener("keydown", esc); window.removeEventListener("resize", close); };
  }, [at]);
  if (list.length < 2) return null;
  const now = list.find((a) => a.id === current) ?? list[0];
  const side = place === "side";
  const show = () => {
    const r = button.current!.getBoundingClientRect();
    setAt(at ? null : side ? { left: r.left, top: r.bottom + 8 } : { right: innerWidth - r.right, top: r.bottom + 8 });
  };
  return (
    <>
      <button ref={button} type="button" onClick={show} aria-expanded={!!at} aria-label={`Instagram account @${now.name}. Switch account`} title={`@${now.name}`}
        className={side ? "flex h-11 w-full items-center gap-2.5 rounded-full bg-dock-ink/10 px-2.5 text-dock-ink transition active:scale-[0.98] narrow:justify-center narrow:px-0"
          : "card flex h-10 shrink-0 items-center gap-1.5 !rounded-full pl-1.5 pr-2.5 text-ink transition active:scale-95"}>
        <Avatar name={now.name} src={accountPicture(now.id)} size={28} />
        <span className={`private min-w-0 truncate text-[14px] font-medium ${side ? "flex-1 text-left narrow:hidden" : "hidden max-w-40 sm:block"}`}>@{now.name}</span>
        <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 transition-transform ${at ? "rotate-180" : ""} ${side ? "narrow:hidden" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {/* Straight into <body>: the menu on the left cuts off what sticks out. */}
      {at && createPortal(
        <div ref={box} role="group" aria-label="Your Instagram accounts" style={at} className="fade-in fixed z-50 max-h-[70dvh] w-[280px] overflow-y-auto rounded-[20px] bg-solid p-2 text-ink shadow-[0_18px_60px_rgba(0,0,0,0.3)] ring-1 ring-ink/10">
          {list.map((a) => {
            const on = a.id === current;
            const inner = (
              <>
                <Avatar name={a.name} src={accountPicture(a.id)} size={32} />
                <span className="private min-w-0 flex-1 truncate">@{a.name}</span>
                {on && <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
              </>
            );
            const look = "flex min-h-12 items-center gap-3 rounded-2xl px-3 text-[15px] font-medium";
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            return on ? <div key={a.id} aria-current="true" className={look}>{inner}</div> : <a key={a.id} href={switchTo(a.id, path)} className={`${look} hover:bg-fill`} onClick={() => setAt(null)}>{inner}</a>;
          })}
        </div>, document.body)}
    </>
  );
}

/** Like on the server: no choice, or one that isn't in the app, is the first account. */
function chosen(list: AccountName[]) {
  const id = Number(document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=(\\d+)`))?.[1]);
  return list.some((a) => a.id === id) ? id : list[0].id;
}

/**
 * Two windows open, and the other one switched: this page still shows the old account, but saving would now go to the new one.
 * So it is covered until you choose.
 */
export function AccountWatch({ list, current }: { list: AccountName[]; current: number }) {
  const [other, setOther] = useState<number | null>(null);
  const path = usePathname();
  const many = list.length > 1;
  // This device still remembers an account that was removed. The page was just made for another one, so remember that one.
  const known = list.map((a) => a.id).join();
  useEffect(() => {
    const id = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=(\\d+)`))?.[1];
    if (id && !known.split(",").includes(id)) document.cookie = `${COOKIE}=${current}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  }, [known, current]);
  useEffect(() => {
    if (!many) return;
    const look = () => { const id = chosen(list); setOther(id === current ? null : id); };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
    channel?.postMessage(current);
    if (channel) channel.onmessage = look;
    const events = ["focus", "pageshow", "visibilitychange"] as const;
    for (const e of events) window.addEventListener(e, look);
    const first = setTimeout(look, 0);
    return () => { channel?.close(); clearTimeout(first); for (const e of events) window.removeEventListener(e, look); };
  }, [many, current, list]);
  const name = (id: number) => `@${list.find((a) => a.id === id)?.name ?? "another account"}`;
  /** Back to the account of this page, without loading it again: what was typed here stays. */
  const stay = async () => {
    await fetch(switchTo(current, path), { redirect: "manual", cache: "no-store" }).catch(() => null);
    if (chosen(list) !== current) return location.assign(switchTo(other!, path)); // it was removed
    setOther(null);
    new BroadcastChannel(CHANNEL).postMessage(current);
  };
  if (!many || other === null) return null;
  return (
    <Popup open title={`You switched to ${name(other)}`} text={`This window still shows ${name(current)}. Which account do you want to use now?`} onCancel={() => {}}>
      <button type="button" className="btn-primary" onClick={() => void stay()}>Stay with {name(current)}</button>
      <button type="button" className="btn" onClick={() => location.assign(switchTo(other, path))}>Go to {name(other)}</button>
    </Popup>
  );
}
