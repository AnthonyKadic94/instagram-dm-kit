/** Folds an element away so the rest of the list closes the gap. Resolves when it is gone; call undo() if the element is reused. */
export async function foldAway(el: HTMLElement | null): Promise<() => void> {
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const { marginTop, marginBottom } = getComputedStyle(el);
  el.style.overflow = "hidden";
  el.style.pointerEvents = "none";
  const fold = el.animate(
    [
      { height: `${el.offsetHeight}px`, marginTop, marginBottom, opacity: 1 },
      { opacity: 0, offset: 0.45 },
      { height: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0 },
    ],
    { duration: 340, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards" },
  );
  await fold.finished.catch(() => {});
  return () => {
    fold.cancel();
    el.style.overflow = "";
    el.style.pointerEvents = "";
  };
}
