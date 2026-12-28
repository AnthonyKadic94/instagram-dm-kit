"use client";

import { GEAR } from "./gear";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { HeaderStatus, HealthDot } from "./health";
import { APP } from "@/lib/name";
import { SMALL_COOKIE } from "@/lib/small-menu";
import { LiquidPill, LiquidStart } from "./liquid";
import { Logo } from "./logo";
import { startTour } from "./tour";

export const spring = { type: "spring", stiffness: 420, damping: 36, mass: 0.9 } as const;

const icon = (d: string, size = 22) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

export const TABS = [
  { href: "/", label: "Overview", d: "M3 11.5L12 4l9 7.5M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5" },
  { href: "/automations", label: "Automations", d: "M13 2.5L4.5 13.5h6.5l-1 8 8.5-11h-6.5l1-8z" },
  { href: "/posts", label: "Posts", d: "M4 4h16v16H4zM10 9l5 3-5 3z" },
  { href: "/inbox", label: "Inbox", d: "M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12z" },
  { href: "/contacts", label: "Contacts", d: "M15.5 19.5v-1a4 4 0 0 0-4-4h-5a4 4 0 0 0-4 4v1M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21.5 19.5v-1a4 4 0 0 0-3-3.9M15 4.1a3.5 3.5 0 0 1 0 6.8" },
] as const;

const match = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

/** Swipe direction, following the order of the menu; Settings (gear, top right) comes after the last item. */
function swipe(from: string, to: string) {
  const place = (p: string) => {
    const i = TABS.findIndex((t) => match(p, t.href));
    return i < 0 ? TABS.length : i;
  };
  const [a, b] = [place(from), place(to)];
  return a === b ? undefined : [b > a ? "swipe-left" : "swipe-right"];
}

/** Opens a page of the menu; it slides in. */
function slideTo(router: ReturnType<typeof useRouter>, from: string, href: string) {
  const root = document.documentElement;
  root.dataset.swipe = ""; // cards don't glide in on top of the slide (cards-in.tsx)
  setTimeout(() => delete root.dataset.swipe, 800);
  router.push(href, { transitionTypes: swipe(from, href) });
}

/** Small spinner that appears inside a link while its page is on the way. */
function Pending({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <span className={`spinner fade-in ${className}`} aria-label="Loading" /> : null;
}

const AHEAD = [...TABS.map((t) => t.href), "/settings", "/automations/library"];
const AWAY_AFTER = 5 * 60_000;

/**
 * Loads all menu pages as soon as the app opens and keeps those copies fresh, so a tapped page can slide in at once.
 * Asking again costs nothing while a copy is still fresh (staleTimes in next.config.ts). Pauses while nobody uses the app.
 */
function useLoadAhead() {
  const router = useRouter();
  useEffect(() => {
    let used = Date.now();
    // Never while the theme is changing (lib/ink.ts): loading pages in the middle of it makes it stutter.
    let waiting: ReturnType<typeof setTimeout>;
    const calm = (run: () => void) => {
      clearTimeout(waiting);
      waiting = setTimeout(() => ("ink" in document.documentElement.dataset ? calm(run) : run()), 300);
    };
    const load = () => {
      if ("ink" in document.documentElement.dataset) return;
      if (document.visibilityState === "visible" && Date.now() - used < AWAY_AFTER) for (const href of AHEAD) router.prefetch(href, { kind: "full" as never });
    };
    const back = () => {
      const away = Date.now() - used;
      used = Date.now();
      if (away > 60_000 && document.visibilityState === "visible") calm(() => router.refresh()); // back after a while: newest data, also in the copies
      else if (away > 5000) calm(load);
    };
    load();
    const every = setInterval(load, 5000);
    const events = ["pointerdown", "scroll", "visibilitychange"] as const;
    for (const e of events) document.addEventListener(e, back, { passive: true });
    // The reel pictures too, so they are there when Automations and Posts slide in.
    const pictures = setTimeout(() => {
      fetch("/api/pictures").then((r) => (r.ok ? (r.json() as Promise<string[]>) : []), () => []).then((all) => all.forEach((src) => { new Image().src = src; }), () => {});
    }, 800);
    return () => {
      clearInterval(every);
      clearTimeout(waiting);
      clearTimeout(pictures);
      for (const e of events) document.removeEventListener(e, back);
    };
  }, [router]);
}

/** Settings only shows in the menu on the left; everywhere else there is the gear at the top right. */
const DOCK = [...TABS, { href: "/settings", label: "Settings", d: GEAR }];

/* The pill of the dock: how long it travels, its curve, and how long it is on its way before the page follows. */
const GLIDE = 380;
const EASE = "cubic-bezier(0.5, 0, 0.2, 1)";
const LEAD = 170;
const useMeasure = typeof window === "undefined" ? useEffect : useLayoutEffect;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The highlight in the dock. It grows a little while it travels to the tapped item and shrinks again when it arrives.
 * Where it has to end up is worked out at once, so it moves in step with the name that opens next to the icon.
 */
function DockPill({ at }: { at: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const was = useRef(-1);

  useMeasure(() => {
    const pill = ref.current;
    const box = pill?.parentElement;
    if (!pill || !box) return;
    /** False when the item isn't in this menu: Settings is only in the menu on the left. */
    const place = (move: boolean) => {
      const down = getComputedStyle(box).flexDirection === "column"; // the menu on the left
      const items = box.querySelectorAll<HTMLElement>("[data-dock]");
      const item = items[at]?.offsetWidth ? items[at] : undefined;
      box.toggleAttribute("data-liquid-ready", !!item);
      pill.style.opacity = item ? "1" : "0";
      if (!item) return false;
      pill.style.transition = move ? `translate ${GLIDE}ms ${EASE}, width ${GLIDE}ms ${EASE}, opacity 150ms` : "none";
      if (down) {
        pill.style.translate = `${item.offsetLeft}px ${item.offsetTop - pill.offsetTop}px`;
        pill.style.width = `${item.offsetWidth}px`;
        return true;
      }
      const style = getComputedStyle(item);
      const closed = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 22; // 22 = the icon
      const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
      const name = item.querySelector<HTMLElement>("[data-name]")?.offsetWidth ?? 0; // 0 on narrow phones: no names there
      pill.style.translate = `${items[0].offsetLeft + at * (closed + gap)}px 0`;
      pill.style.width = `${closed + name}px`;
      return true;
    };
    const move = was.current >= 0 && at >= 0 && was.current !== at && !calm();
    const there = place(move);
    if (move && there) pill.animate([{ scale: "1", easing: "ease-in-out" }, { scale: "1.08 1.16", offset: 0.45, easing: "ease-in-out" }, { scale: "1" }], { duration: GLIDE });
    was.current = there ? at : -1;
    const again = () => { was.current = place(false) ? at : -1; };
    addEventListener("resize", again);
    addEventListener("menu-moved", again); // Settings > Appearance > Menu
    document.fonts?.ready.then(again);
    return () => {
      removeEventListener("resize", again);
      removeEventListener("menu-moved", again);
    };
  }, [at]);

  return <span ref={ref} aria-hidden className="pointer-events-none absolute left-0 top-1.5 h-12 rounded-full bg-dock-on opacity-0" />;
}

/**
 * Floating ink dock (all screen sizes). The white pill flows to the tapped item immediately,
 * before the page has arrived, so every tap gets instant feedback. The page blurs and fades out behind it
 * (.dock-fade in globals.css); that layer is under the save bar of the editor.
 * With Settings > Appearance > Menu on "side" it is a dark panel on the left instead (icons only on a tablet), with the
 * app name at the top and Settings at the bottom, so the page has no header there. Phones get the MenuButton.
 */
export function Dock({ accounts }: { accounts?: React.ReactNode }) {
  useLoadAhead();
  const path = usePathname();
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  // A tap counts until the address changes; after that the address decides again.
  const pending = tapped && tapped.from === path ? tapped.href : null;
  const active = pending ?? DOCK.find((t) => match(path, t.href))?.href ?? null;
  const router = useRouter();
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), [path]);

  /** The pill leaves first; the page follows while it is on its way, so preparing the page doesn't stall the pill. */
  const go = (href: string, e: { preventDefault: () => void }) => {
    clearTimeout(wait.current);
    if (href === path || calm()) return;
    e.preventDefault();
    wait.current = setTimeout(() => slideTo(router, path, href), LEAD);
  };

  return (
    <>
    <div aria-hidden style={{ viewTransitionName: "dock-fade" }} className="dock-fade"><i /><i /><i /><b /></div>
    <nav id="dock" style={{ viewTransitionName: "dock" }} className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] md:pb-5 side:max-md:hidden side:md:inset-y-0 side:md:right-auto side:md:p-0">
      <div className="pointer-events-auto relative flex items-center gap-0.5 rounded-full bg-dock p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.25)] side:md:w-[var(--side)] side:md:flex-col side:md:items-stretch side:md:gap-1 side:md:overflow-y-auto side:md:overflow-x-hidden side:md:rounded-none side:md:px-3.5 side:md:pb-5 side:md:pt-[calc(env(safe-area-inset-top)+20px)] side:md:shadow-[inset_-1px_0_0_rgba(255,255,255,0.07)]">
        <div className="hidden shrink-0 items-center gap-2.5 side:md:flex narrow:justify-center">
          <LogoButton><HealthDot className="absolute -right-1 top-0 wide:hidden" /></LogoButton>
          <HomeLink className="flex min-w-0 flex-col gap-1.5 active:opacity-70 narrow:hidden">
            <span className="text-[15px] font-semibold leading-none text-dock-ink">{APP}</span>
            <HeaderStatus />
          </HomeLink>
        </div>
        {accounts && <div className="mt-4 hidden shrink-0 side:md:block">{accounts}</div>}
        <span aria-hidden className="mx-2.5 mb-3 mt-4 hidden h-px shrink-0 bg-dock-ink/15 side:md:block" />
        <DockPill at={DOCK.findIndex((t) => t.href === active)} />
        {DOCK.map((t) => {
          const on = active === t.href;
          const settings = t.href === "/settings";
          return (
            <Link
              key={t.href}
              data-dock
              href={t.href}
              prefetch // the whole page is fetched ahead, so the real page swipes in instead of a loading screen
              transitionTypes={swipe(path, t.href)}
              aria-label={t.label}
              aria-current={on ? "page" : undefined}
              onClick={() => {
                setTapped({ href: t.href, from: path });
                if (settings && !on) rememberPage(path + location.search); // where "Back" goes
              }}
              onNavigate={(e) => go(t.href, e)}
              className={`relative h-12 shrink-0 items-center rounded-full px-2.5 ${settings ? "hidden side:md:mt-auto side:md:flex" : "flex"} transition-[color,scale] duration-300 active:scale-95 min-[400px]:px-3 ${on ? "text-dock-on-ink" : "text-dock-ink/60 hover:text-dock-ink"}`}
            >
              {on && <LiquidStart className="bg-dock-on" />}
              <span className="relative grid place-items-center">
                {icon(t.d)}
                <Pending className="absolute -right-1.5 -top-1.5 !h-3 !w-3 !border-[1.5px]" />
              </span>
              <span aria-hidden className={`relative hidden transition-[grid-template-columns,opacity] duration-[380ms] ease-[cubic-bezier(0.5,0,0.2,1)] motion-reduce:transition-none min-[400px]:grid narrow:!hidden wide:!grid-cols-[1fr] wide:!opacity-100 ${on ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0"}`}>
                <span className="min-w-0 overflow-hidden">
                  <span data-name className="inline-block whitespace-nowrap pl-2 pr-1 text-[15px] font-medium">{t.label}</span>
                </span>
              </span>
            </Link>
          );
        })}
      </div>
      <FoldMenu />
    </nav>
    </>
  );
}

/** On the edge of the menu on the left (laptop): folds it to only icons, and back. Remembered on this device. */
function FoldMenu() {
  const fold = () => {
    const root = document.documentElement, room = document.getElementById("room"), box = document.querySelector<HTMLElement>("#dock > div");
    const from = getComputedStyle(root).getPropertyValue("--side");
    const small = root.toggleAttribute("data-small");
    document.cookie = `${SMALL_COOKIE}=${small ? 1 : ""}; path=/; max-age=${small ? 31536000 : 0}; samesite=lax`;
    dispatchEvent(new Event("menu-moved")); // the pill takes its new width
    if (calm()) return;
    const to = getComputedStyle(root).getPropertyValue("--side");
    const how = { duration: 300, easing: EASE };
    room?.animate({ paddingLeft: [from, to] }, how);
    box?.animate({ width: [from, to] }, how);
    document.getElementById("fold-menu")?.animate({ left: [`calc(${from} - 14px)`, `calc(${to} - 14px)`] }, how);
  };
  return (
    <button id="fold-menu" type="button" aria-label="Make the menu smaller or bigger" title="Smaller or bigger menu" onClick={fold} className="pointer-events-auto absolute left-[calc(var(--side)-14px)] top-[66px] hidden h-7 w-7 cursor-pointer place-items-center rounded-full bg-tint text-ink shadow-[0_2px_10px_rgba(0,0,0,0.25)] ring-1 ring-ink/10 transition-[scale] active:scale-90 side:lg:grid">
      <span className="grid transition-transform duration-300 narrow:rotate-180">{icon("M14.5 6l-6 6 6 6", 14)}</span>
    </button>
  );
}

const SETTINGS = "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5";
const DRAWER_OUT = 300; // same as .drawer-panel in globals.css

/**
 * Phones, with Settings > Appearance > Menu on "side": a button that stays at the top right. The menu comes in from the
 * right; it is a <dialog>, so the keyboard stays inside it and Escape closes it. Settings is in it too, instead of the gear.
 */
export function MenuButton() {
  const path = usePathname();
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);

  const show = () => {
    const d = box.current;
    if (!d) return;
    clearTimeout(wait.current);
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("nav")?.focus({ preventScroll: true }); // the menu itself, so no button looks chosen
    void d.offsetWidth; // starts outside the screen, so it can slide in
    d.toggleAttribute("data-shown", true);
    setOpen(true);
  };
  /** Slides out first; `then` runs when it is gone. */
  const hide = (then?: () => void) => {
    const d = box.current;
    clearTimeout(wait.current);
    d?.removeAttribute("data-shown");
    setOpen(false);
    wait.current = setTimeout(() => {
      d?.close();
      then?.();
    }, calm() ? 0 : DRAWER_OUT);
  };
  useEffect(() => {
    // Something else needs the screen (unsaved-guard.tsx)
    const close = () => { if (box.current?.open) hide(); };
    addEventListener("close-menu", close);
    return () => removeEventListener("close-menu", close);
  }, []);
  useEffect(() => {
    // Another page while it was open (the back button of the phone): close it.
    const d = box.current;
    return () => {
      clearTimeout(wait.current);
      d?.removeAttribute("data-shown");
      d?.close();
      setOpen(false);
    };
  }, [path]);

  return (
    <div className="hidden h-10 w-10 shrink-0 side:max-md:block">
      <button
        type="button"
        aria-label="Menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
        style={{ viewTransitionName: "menu-button" }}
        className="fixed right-5 top-[calc(env(safe-area-inset-top)+20px)] z-30 grid h-10 w-10 place-items-center rounded-full bg-dock text-dock-ink shadow-[0_6px_20px_rgba(0,0,0,0.18)] transition-[scale] active:scale-90"
      >
        {icon("M4 7.5h16M4 12h16M4 16.5h16", 20)}
      </button>
      <dialog ref={box} aria-label="Menu" className="drawer" onCancel={(e) => { e.preventDefault(); hide(); }}>
        <div className="drawer-scrim" onClick={() => hide()} />
        <nav tabIndex={-1} className="drawer-panel flex flex-col gap-1 overflow-y-auto overscroll-contain rounded-l-[28px] bg-dock px-3 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-[calc(env(safe-area-inset-top)+20px)] text-dock-ink">
          <button type="button" aria-label="Close menu" onClick={() => hide()} className="mb-3 mr-2 grid h-10 w-10 shrink-0 place-items-center self-end rounded-full bg-dock-ink/10 active:scale-90">
            {icon("M6 6l12 12M18 6L6 18", 20)}
          </button>
          {[...TABS, { href: "/settings", label: "Settings", d: SETTINGS }].map((t) => {
            const on = match(path, t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                prefetch
                aria-current={on ? "page" : undefined}
                onNavigate={(e) => {
                  e.preventDefault();
                  if (t.href === "/settings" && !on) rememberPage(path + location.search); // where "Back" goes
                  hide(() => slideTo(router, path, t.href));
                }}
                className={`flex h-[52px] shrink-0 items-center gap-3 rounded-full px-4 text-[17px] font-medium active:scale-[0.98] ${on ? "bg-dock-on text-dock-on-ink" : "text-dock-ink/75"}`}
              >
                {icon(t.d)}
                {t.label}
              </Link>
            );
          })}
        </nav>
      </dialog>
    </div>
  );
}

/**
 * The logo at the top left starts the tour (tour.tsx), which begins on the Overview. It is a link, so unsaved changes
 * are asked about first (unsaved-guard.tsx).
 */
export function LogoButton({ children }: { children?: React.ReactNode }) {
  return (
    <Link href="/" data-tour-start transitionTypes={swipe(usePathname(), "/")} aria-label="Show me around the app" title="Show me around" onNavigate={startTour} className="relative shrink-0 transition active:scale-90">
      <Logo height={40} />
      {children}
    </Link>
  );
}

/** App name at the top left; goes to the Overview. */
export function HomeLink({ className, children }: { className?: string; children: React.ReactNode }) {
  return <Link href="/" transitionTypes={swipe(usePathname(), "/")} className={className}>{children}</Link>;
}

/** The page you were on before Settings: the gear and the back button go there. */
let lastPage = "/";
const lastWatchers = new Set<() => void>();
const watchLast = (f: () => void) => {
  lastWatchers.add(f);
  return () => void lastWatchers.delete(f);
};
function rememberPage(href: string) {
  if (href === lastPage) return;
  lastPage = href;
  lastWatchers.forEach((f) => f());
}

/** "‹ Back" at the top left of Settings. */
export function BackFromSettings() {
  const to = useSyncExternalStore(watchLast, () => lastPage, () => "/");
  return (
    <LinkButton href={to} prefetch transitionTypes={swipe("/settings", to.split("?")[0])} className="card inline-flex h-10 items-center gap-1 !rounded-full pl-2.5 pr-4 text-[15px] font-medium transition active:scale-95">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
      Back
    </LinkButton>
  );
}

/** Round gear button (top right): opens Settings, and closes it again by going back to the page you came from. */
export function SettingsButton() {
  const path = usePathname();
  const [tapped, setTapped] = useState<string | null>(null);
  const last = useSyncExternalStore(watchLast, () => lastPage, () => "/");
  const open = match(path, "/settings");
  useEffect(() => {
    if (!open) rememberPage(path + location.search);
  }, [open, path]);
  const on = tapped === path ? !open : open; // shows the result of the tap at once
  const to = open ? last : "/settings";
  return (
    <Link
      href={to}
      prefetch
      transitionTypes={swipe(path, to.split("?")[0])}
      aria-label={open ? "Close settings" : "Settings"}
      onClick={() => {
        setTapped(path);
        if (!open) rememberPage(path + location.search); // with the chosen filter
      }}
      className={`card relative grid h-10 w-10 shrink-0 side:max-md:hidden place-items-center !rounded-full transition active:scale-90 ${on ? "!bg-ink text-on-ink" : "text-ink"}`}
    >
      {icon(GEAR, 20)}
      <Pending className="absolute -right-0.5 -top-0.5 !h-3 !w-3 !border-[1.5px] text-ink" />
    </Link>
  );
}

/** A link styled as a button (or any tappable link) that shows a spinner the moment it is tapped. */
export function LinkButton({ href, className, children, ...rest }: { href: string; className?: string; children: React.ReactNode } & Omit<React.ComponentProps<typeof Link>, "href" | "className" | "children">) {
  return (
    <Link href={href} className={className} {...rest}>
      {children}
      <Pending />
    </Link>
  );
}

/** Spinner for use inside any <Link>, shown while that link's page loads. */
export function PendingDot({ className }: { className?: string }) {
  return <Pending className={className} />;
}

/**
 * Pill group of links (segmented-control look). The ink thumb flows to the tapped option at once,
 * while the page with the new filter loads.
 */
export function PillLinks({ options, current, small }: { options: { href: string; label: string; key: string }[]; current: string; small?: boolean }) {
  const [tapped, setTapped] = useState<{ key: string; from: string } | null>(null);
  const on = tapped && tapped.from === current ? tapped.key : current;
  return (
    <div className="relative inline-flex shrink-0 rounded-full bg-tint/60 p-1">
      <LiquidPill active={on} />
      {options.map((o) => (
        <Link
          key={o.key}
          data-liquid={on === o.key ? "on" : undefined}
          href={o.href}
          scroll={false}
          onClick={() => setTapped({ key: o.key, from: current })}
          className={`relative rounded-full font-medium ${small ? "px-3 py-1 text-[13px]" : "px-4 py-1.5 text-[14px]"}`}
        >
          {on === o.key && <LiquidStart />}
          <span className={`relative transition-colors ${on === o.key ? "text-on-ink" : "text-muted"}`}>{o.label}</span>
        </Link>
      ))}
    </div>
  );
}
