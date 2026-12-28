"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useAllWell } from "./health";

/** How to get to a page: the links that are tapped one after the other. `target` is what stays lit there (the first match). `press` is a button or switch in it that the tour really presses. */
type Step = { go: string[]; target: string; title: string; text: string; press?: string; /** Has to be opened first, otherwise the target can't be seen. */ open?: string };

const STEPS: Step[] = [
  { go: ["/"], target: '[data-tour="activity"]', title: "Your numbers", text: "See how many people commented, how many used your keywords and how many left their email." },
  { go: ["/automations"], target: "main [data-shared]", title: "Your automations", text: "Each card is one automation flow. You can use it on multiple reels." },
  { go: ["/automations", "/automations/new"], target: "main section.card", title: "Make a new one", text: "Choose the reel, type the keyword people comment and write your DM." },
  { go: ["/automations", "/automations/example"], target: "main section.card", title: "See what it brings", text: "Follow people from the first view to the last step." },
  { go: ["/posts"], target: "main .card", title: "Your posts and reels", text: "A green ring means an automation is on." },
  { go: ["/inbox"], target: "main .card", title: "Your inbox", text: "Read every chat and answer yourself. You can write until 24 hours after someone's last message." },
  { go: ["/contacts"], target: 'main nav[aria-label="Show"]', title: "Your contacts", text: "Everyone who wrote to you, in one list. Show only people who left their email, and download the list for your newsletter." },
  { go: ["/settings"], target: '[data-topic="app"]', press: '[data-topic="app"] > button[aria-expanded="false"]', title: "New versions", text: "You see here when there is an update. Copy the text you get here and give it to Claude. Claude then updates your app." },
  { go: ["/settings"], open: '[data-topic="look"] > button[aria-expanded="false"]', target: '[data-tour="appearance"]', press: '[data-tour="appearance"] .switch', title: "Make it yours", text: "Choose light or dark. Then go through the other settings and set the app up the way you like. Press the logo to see this tour again." },
];

type Box = { x: number; y: number; w: number; h: number; r: number };
const EDGE = 6; // the ring lies this far around the thing
const GAP = 14; // between the lit part and the card
const SEEN = "tour-seen";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, still() ? Math.min(ms, 60) : ms));
const seen = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const first = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find(seen);

/** Starts the tour; the logo does this too (nav.tsx). */
export const startTour = () => void dispatchEvent(new Event("start-tour"));

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  const round = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 16;
  const x = Math.max(4, r.left - EDGE), w = Math.min(innerWidth - 4, r.right + EDGE) - x;
  return { x, y: r.top - EDGE, w, h: r.height + 2 * EDGE, r: Math.min(round + EDGE, r.height / 2 + EDGE) };
}

/** The tour starts by itself once on every device, as soon as the app works. */
export function Tour() {
  const [on, setOn] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const well = useAllWell();

  useEffect(() => {
    const start = () => {
      try { localStorage.setItem(SEEN, "1"); } catch {}
      setOn(true);
    };
    addEventListener("start-tour", start);
    let auto: ReturnType<typeof setTimeout>;
    if (path === "/" && well) auto = setTimeout(() => {
      try { if (localStorage.getItem(SEEN)) return; } catch { return; } // can't remember it: don't show it again and again
      if (!document.querySelector('[role="alertdialog"], dialog[open]')) start();
    }, 1200);
    return () => {
      removeEventListener("start-tour", start);
      clearTimeout(auto);
    };
  }, [path, well]);

  if (!on) return null;
  return <Guide onDone={(stay) => { setOn(false); if (!stay && location.pathname !== "/") router.push("/", { transitionTypes: ["swipe-right"] }); }} />;
}

/**
 * Lies over the real app: a hand (phone) or a cursor (laptop) goes to the real button and presses it, then the page
 * dims except for one thing, and a card explains it. Only the updates card really opens and the theme really changes, in the last two steps.
 */
function Guide({ onDone }: { /** `stay`: they saw all of it and now look around on the page where it ended. */ onDone: (stay: boolean) => void }) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false); // false: on the way to the next thing
  const [lit, setLit] = useState(false); // a button lights up while it is pressed
  const [box, setBox] = useState<Box | null>(null);
  const [spot, setSpot] = useState<{ left: number; top: number; arrow: "up" | "down" | null; at: number }>({ left: 0, top: 0, arrow: null, at: 0 });
  const [hand] = useState(() => innerWidth < 768 || matchMedia("(pointer: coarse)").matches);
  const [pointer, setPointer] = useState(() => ({ x: innerWidth / 2, y: innerHeight * 0.6 }));
  const [presses, setPresses] = useState(0);
  const [showing, setShowing] = useState(false); // the pointer is back while the card is open, to press something in it
  const turned = useRef(new Set<string>()); // each one is pressed only once, also when they go back and forth
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const run = useRef(0); // goes up with every step; an older one that is still waiting then stops

  /** Above everything, also above the menu of the phone, which is a <dialog>. */
  const onTop = () => {
    const el = root.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  };
  useLayoutEffect(onTop, []);

  /** Room at the top and bottom that the notch and the home bar don't take. */
  const edges = () => {
    const s = root.current && getComputedStyle(root.current);
    return { top: Math.max(12, (parseFloat(s?.scrollPaddingTop || "") || 0) + 6), bottom: innerHeight - Math.max(12, (parseFloat(s?.scrollPaddingBottom || "") || 0) + 6) };
  };

  /** Where the lit part and the card go: the card under it, or above it. A long thing is lit as far as the card leaves room. */
  const place = useCallback((selector: string) => {
    const high = card.current?.offsetHeight ?? 190, wide = card.current?.offsetWidth ?? 340;
    const { top, bottom } = edges();
    const el = first(selector);
    if (!el) {
      setBox(null);
      return setSpot({ left: (innerWidth - wide) / 2, top: (innerHeight - high) / 2, arrow: null, at: 0 });
    }
    const b = boxOf(el);
    const from = Math.max(top, b.y);
    let to = Math.min(bottom, b.y + b.h);
    const above = bottom - to < high + GAP && from - top >= high + GAP;
    if (!above) to = Math.min(to, bottom - high - GAP);
    const next = { ...b, y: from, h: Math.max(24, to - from) };
    const left = Math.max(16, Math.min(innerWidth - wide - 16, b.x + b.w / 2 - wide / 2));
    setBox((old) => (old && (Object.keys(next) as (keyof Box)[]).every((k) => Math.abs(old[k] - next[k]) < 0.5) ? old : next));
    setSpot({ left, top: above ? from - GAP - high : from + next.h + GAP, arrow: above ? "down" : "up", at: Math.max(30, Math.min(wide - 30, b.x + b.w / 2 - left)) });
  }, []);

  const go = useCallback(async (i: number) => {
    const mine = ++run.current;
    const stop = () => mine !== run.current;
    const until = async (ready: () => unknown, most = 10_000) => {
      for (const end = Date.now() + most; !ready() && !stop() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 80));
    };
    const moveTo = (b: Box) => setPointer({ x: b.x + b.w / 2, y: b.y + Math.min(b.h / 2, innerHeight * 0.3) });

    /** Goes to a real button, lights it up and presses it. */
    const press = async (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      if (r.top < 8 || r.bottom > innerHeight - 8) {
        el.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
        await wait(550);
      }
      const b = boxOf(el);
      moveTo(b);
      await wait(620);
      if (stop()) return;
      setBox(b);
      setLit(true);
      await wait(280);
      setPresses((n) => n + 1);
      await wait(200);
      if (stop()) return;
      el.click();
      await wait(240);
      setLit(false);
    };

    /** The link in the menu, else the one on the page. On a phone with the menu at the top right, that menu opens first. */
    const link = async (href: string) => {
      const at = `a[href="${href}"]`;
      const dock = first(`nav ${at}[data-dock]`);
      if (dock) return dock;
      const menu = first('button[aria-label="Menu"]');
      if (menu && document.querySelector(`.drawer ${at}`)) {
        await press(menu);
        if (stop()) return;
        onTop();
        await wait(320);
        return first(`.drawer[open] ${at}`);
      }
      return first(`header ${at}:not([data-tour-start])`) ?? first(`main ${at}.btn, main ${at}.btn-primary`) ?? first(`main ${at}`);
    };

    setShown(false);
    setShowing(false);
    await wait(260);
    if (stop()) return;
    setIndex(i);
    const { go: way, target, press: turn, open } = STEPS[i];
    if (location.pathname !== way.at(-1)) {
      for (const href of way) {
        if (location.pathname === href) continue;
        let el = await link(href);
        if (!el && href !== way[0]) { // the page is still loading
          await until(() => first(`main a[href="${href}"]`), 6000);
          el = await link(href);
        }
        if (stop()) return;
        if (el) await press(el);
        await until(() => location.pathname === href, el ? 8000 : 0);
        if (stop()) return;
        if (location.pathname !== href) {
          router.push(href);
          await until(() => location.pathname === href);
        }
        await wait(480); // the page slides in
      }
    }
    await until(() => first(open ?? target) || first(target), open ? 3000 : undefined);
    const shut = open && first(open);
    if (shut && !stop()) { await press(shut); await wait(360); }
    await until(() => first(target));
    if (stop()) return;
    // Scroll it to where it fits together with the card.
    const el = first(target);
    if (el) {
      const { top, bottom } = edges();
      const b = boxOf(el), high = (card.current?.offsetHeight ?? 190) + GAP;
      const goal = top + Math.max(0, (bottom - top - high - b.h) / 2);
      if (Math.abs(b.y - goal) > 8) {
        const before = scrollY;
        scrollBy({ top: b.y - goal, behavior: still() ? "auto" : "smooth" });
        await wait(60);
        if (scrollY !== before) await wait(500);
      }
      if (stop()) return;
      const now = boxOf(el);
      moveTo({ ...now, y: Math.max(top, now.y) });
      await wait(620);
      setPresses((n) => n + 1);
      await wait(260);
    }
    if (stop()) return;
    place(target);
    setShown(true);
    if (!turn || turned.current.has(turn)) return;
    await wait(1100);
    const control = first(turn);
    if (stop() || !control) return;
    setShowing(true);
    moveTo(boxOf(control));
    await wait(700);
    if (stop()) return;
    setPresses((n) => n + 1);
    await wait(200);
    if (stop()) return;
    turned.current.add(turn);
    control.click();
    await wait(1500);
    if (!stop()) setShowing(false);
  }, [place, router]);

  useEffect(() => {
    const now = run;
    const begin = setTimeout(() => void go(0), 0);
    return () => {
      clearTimeout(begin);
      now.current++;
    };
  }, [go]);

  // Keeps the light on its thing while pictures load or the screen turns.
  useEffect(() => {
    if (!shown) return;
    card.current?.querySelector<HTMLElement>("[data-next]")?.focus({ preventScroll: true });
    const follow = setInterval(() => place(STEPS[index].target), 250);
    return () => clearInterval(follow);
  }, [shown, index, place]);

  const last = index === STEPS.length - 1;
  const next = () => (last ? onDone(true) : void go(index + 1));

  // The page underneath stays where it is; the keyboard stays in the card.
  useEffect(() => {
    const el = root.current;
    const hold = (e: Event) => e.preventDefault();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return onDone(last); }
      if (shown && e.key === "ArrowRight") return next();
      if (shown && e.key === "ArrowLeft" && index) return void go(index - 1);
      const buttons = shown ? [...(card.current?.querySelectorAll("button") ?? [])] : [];
      if (e.key === "Tab" && buttons.length) buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? buttons.length - 1 : 1) + buttons.length) % buttons.length].focus();
      else if (shown && (e.key === "Enter" || e.key === " ") && buttons.includes(document.activeElement as HTMLButtonElement)) return;
      e.preventDefault();
    };
    el?.addEventListener("wheel", hold, { passive: false });
    el?.addEventListener("touchmove", hold, { passive: false });
    window.addEventListener("keydown", key, true);
    return () => {
      el?.removeEventListener("wheel", hold);
      el?.removeEventListener("touchmove", hold);
      window.removeEventListener("keydown", key, true);
    };
  });

  const step = STEPS[index];
  return createPortal(
    <div ref={root} popover="manual" role="dialog" aria-modal="true" aria-label="Tour of the app" className="tour" data-moving={shown ? undefined : ""}>
      {box && <div aria-hidden className="tour-light" data-on={shown || lit ? "" : undefined} style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.r }} />}
      <div ref={card} inert={!shown} className="tour-card" data-on={shown ? "" : undefined} style={{ left: spot.left, top: spot.top }}>
        {spot.arrow && <span aria-hidden className="tour-arrow" data-side={spot.arrow} style={{ left: spot.at }} />}
        <div aria-live="polite">
          <p className="num text-[13px] font-medium text-muted">Quick tour: step {index + 1} out of {STEPS.length}</p>
          <h2 className="card-title mt-0.5">{step.title}</h2>
          <p className="mt-1 text-[15px] leading-snug text-muted">{step.text}</p>
        </div>
        <div aria-hidden className="mt-4 flex gap-1">
          {STEPS.map((s, i) => <i key={s.title} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= index ? "bg-green" : "bg-fill"}`} />)}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {!last && <button type="button" className="mr-auto py-2 pr-2 text-[15px] font-medium text-muted" onClick={() => onDone(false)}>Skip</button>}
          {index > 0 && <button type="button" className={`btn ${last ? "mr-auto" : ""}`} onClick={() => void go(index - 1)}>Back</button>}
          <button type="button" data-next className="btn-primary !px-6" onClick={next}>{last ? "End the tour" : "Next"}</button>
        </div>
      </div>
      <div aria-hidden className="tour-pointer" data-rest={shown && !showing ? "" : undefined} style={{ translate: `${pointer.x}px ${pointer.y}px` }}>
        {presses > 0 && <span key={presses} className="tour-ring" />}
        <span key={`p${presses}`} className={presses ? "tour-press" : ""}>{hand ? <Hand /> : <Cursor />}</span>
      </div>
    </div>,
    document.body,
  );
}

// Both are drawn so that the tip lies exactly on the point (see .tour-pointer in globals.css).
const Hand = () => (
  <svg viewBox="0 0 24 24" className="-ml-[17px] -mt-[4px] block h-[50px] w-[50px]" fill="#fff" stroke="#141517" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 14V4a2 2 0 0 1 4 0v6a2 2 0 0 1 4 0 2 2 0 0 1 4 1 2 2 0 0 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82z" />
    <path d="M10 9.5v3M14 10v2.5M18 11v2" fill="none" />
  </svg>
);
const Cursor = () => (
  <svg viewBox="0 0 24 24" className="-ml-[6px] -mt-[4px] block h-[36px] w-[36px]" fill="#141517" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round">
    <path d="M4 2.7v16.6l4.3-4.1 2.8 6.3 3-1.3-2.8-6.2h6z" />
  </svg>
);
