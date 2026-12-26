import type { MenuPlace } from "./theme";

const OUT = 320;
const IN = 460;
const EASE = "cubic-bezier(0.45, 0, 0.2, 1)"; // eases in and out

export const menuPlace = (): MenuPlace => (document.documentElement.dataset.menu === "side" ? "side" : "bottom");

function put(place: MenuPlace) {
  document.documentElement.dataset.menu = place;
  dispatchEvent(new Event("menu-moved")); // the pill of the menu has to find its place again (nav.tsx)
}

/** The old menu slides out of the screen, then the new one slides in. The page makes room, or takes it back, at the same time. */
async function swap(to: MenuPlace) {
  const dock = document.getElementById("dock"), room = document.getElementById("room"), main = room?.querySelector("main");
  if (!dock || !room || !main || matchMedia("(prefers-reduced-motion: reduce)").matches) return put(to);
  const wide = matchMedia("(min-width: 48rem)").matches; // on a phone "side" is only a button at the top right
  const away = (place: MenuPlace) => (place === "side" ? "-100% 0" : "0 110%");
  const space = () => getComputedStyle(room).paddingLeft;
  const extras = () => [...document.querySelectorAll<HTMLElement>("#room > header, .dock-fade")];
  const from = menuPlace();

  const out: KeyframeAnimationOptions = { duration: OUT, easing: EASE, fill: "forwards" };
  const leaving = [
    dock.animate({ translate: ["0 0", away(from)] }, out),
    ...extras().map((el) => (wide || el.matches(".dock-fade") ? el.animate({ opacity: [1, 0] }, out) : null)),
    from === "side" ? room.animate({ paddingLeft: [space(), "0px"] }, out) : null,
  ].filter((a) => a !== null);
  await Promise.all(leaving.map((a) => a.finished.catch(() => {})));

  const top = main.getBoundingClientRect().top;
  put(to);
  for (const a of leaving) a.cancel();
  const into: KeyframeAnimationOptions = { duration: IN, easing: EASE };
  const coming = [
    dock.animate({ translate: [away(to), "0 0"] }, into),
    ...extras().map((el) => (wide || el.matches(".dock-fade") ? el.animate({ opacity: [0, 1] }, into) : null)),
    to === "side" ? room.animate({ paddingLeft: ["0px", space()] }, into) : null,
  ].filter((a) => a !== null);
  // The header at the top comes or goes with the menu: the page glides to its new height instead of jumping.
  const jump = top - main.getBoundingClientRect().top;
  if (Math.abs(jump) > 1) coming.push(main.animate({ translate: [`0 ${jump}px`, "0 0"] }, into));
  await Promise.all(coming.map((a) => a.finished.catch(() => {})));
}

let wanted: MenuPlace | null = null;
let running: Promise<void> | null = null;

/** Moves the menu. Pressed again on the way: it finishes this move first, and then goes where the last press said. */
export function moveMenu(to: MenuPlace): Promise<void> {
  wanted = to;
  running ??= (async () => {
    while (wanted && wanted !== menuPlace()) await swap(wanted);
  })().finally(() => { running = null; });
  return running;
}
