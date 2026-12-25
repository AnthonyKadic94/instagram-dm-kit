type WithTransition = Document & { startViewTransition?: (run: () => void) => { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void } };

const POINTS = 72;
const STEPS = 60;
const MS = 1150;
const TURN_MS = 260; // slows down, stands still, flows the other way
/** The drop that is spreading or flowing back right now. */
let running: { turn: () => boolean; done: Promise<void> } | null = null;

/** The edge of the drop at one moment: a circle with soft bulges that calm down while it spreads. */
function blob(x: number, y: number, radius: number, wobble: number, turn: number) {
  const points = Array.from({ length: POINTS }, (_, i) => {
    const a = (i / POINTS) * Math.PI * 2;
    const wave = 0.65 * Math.sin(3 * a + 0.7 + turn) + 0.35 * Math.sin(5 * a + 2.1 + turn);
    const r = radius * (1 + wobble * wave);
    return `${(x + Math.cos(a) * r).toFixed(1)}px ${(y + Math.sin(a) * r).toFixed(1)}px`;
  });
  return `polygon(${points.join(",")})`;
}

/**
 * Call this when the switch comes on the screen: the browser takes one invisible picture of the page, so the first real
 * change doesn't have to start cold.
 */
export function warmInk() {
  const doc = document as WithTransition;
  const root = document.documentElement;
  if (running || "ink" in root.dataset || !doc.startViewTransition || document.visibilityState !== "visible" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.dataset.ink = "warm";
  const done = () => { if (root.dataset.ink === "warm") delete root.dataset.ink; };
  try {
    const t = doc.startViewTransition(() => {});
    t.ready.then(() => t.skipTransition(), () => {});
    t.finished.then(done, done);
  } catch { done(); }
}

/**
 * Runs `change` (which sets the new theme) and lets the new colours spread over the screen from one point,
 * like a drop of ink. Called again before it is done, the same drop turns around and flows back (or forward again),
 * so it never starts over halfway. If it ends small, `undo` puts the old theme back.
 * Where the browser can't do this, or the person asked for less movement, it changes at once.
 */
export function inkDrop(point: { x: number; y: number }, change: () => void, undo: () => void): Promise<void> {
  if (running) {
    const { turn, done } = running;
    return turn() ? done : done.then(() => inkDrop(point, change, undo)); // just finished: a new drop right after it
  }
  const doc = document as WithTransition;
  if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    change();
    return Promise.resolve();
  }
  let back = false;
  let over = false;
  let drop: Animation | null = null;
  let speed = 1;
  let turning = 0;
  /** Turns around like something with weight, instead of jumping to the other direction. */
  const ease = () => {
    const d = drop;
    if (!d) return;
    cancelAnimationFrame(turning);
    d.pause();
    let at = Number(d.currentTime ?? 0);
    let before = performance.now();
    const step = (now: number) => {
      const passed = Math.min(40, Math.max(0, now - before));
      before = now;
      const goal = back ? -1 : 1;
      speed += Math.sign(goal - speed) * Math.min(Math.abs(goal - speed), (2 * passed) / TURN_MS);
      at += speed * passed;
      if (at <= 0 || at >= MS) {
        if ((at <= 0) === back) { d.playbackRate = goal; d.finish(); return; }
        at = Math.max(0, Math.min(MS, at)); // was still moving the old way: wait at the edge
      }
      d.currentTime = at;
      if (speed !== goal) turning = requestAnimationFrame(step);
      else { d.playbackRate = goal; d.play(); }
    };
    turning = requestAnimationFrame(step);
  };
  const spread = async () => {
    const root = document.documentElement;
    root.dataset.ink = "";
    const { x, y } = point;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const transition = doc.startViewTransition!(change);
    try {
      await transition.ready;
      const frames = Array.from({ length: STEPS + 1 }, (_, i) => {
        const t = i / STEPS;
        const spread = (1 - Math.cos(Math.PI * t)) / 2; // eases in, flows, eases out: no sudden change of speed anywhere
        const wobble = 0.16 * (1 - spread);
        return blob(x, y, spread * far * 1.03, wobble, spread * 0.9);
      });
      drop = root.animate({ clipPath: frames }, { duration: MS, easing: "linear", fill: "both", pseudoElement: "::view-transition-new(root)" });
      if (back) drop.playbackRate = speed = -1; // turned around before it could start: nothing to see
      await new Promise<void>((done) => { drop!.onfinish = drop!.oncancel = () => done(); });
    } catch {} // skipped (for example the tab was hidden): the new colours are already there
    over = true;
    if (back) undo(); // the drop is a dot now, so nobody sees this
    await transition.finished.catch(() => {});
    cancelAnimationFrame(turning);
    drop?.cancel(); // a finished drop keeps its shape, and would cut off the next one
    delete root.dataset.ink;
    running = null;
  };
  running = {
    turn: () => {
      if (over) return false;
      back = !back;
      ease();
      return true;
    },
    done: Promise.resolve(),
  };
  return (running.done = spread());
}
