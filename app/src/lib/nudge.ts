/** "This can't be done yet": the button moves left and right once. Nothing moves for people who turned motion off. */
export function nudge(el: Element | null | undefined) {
  if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.animate([0, -8, 8, -4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: "ease-in-out" });
}
