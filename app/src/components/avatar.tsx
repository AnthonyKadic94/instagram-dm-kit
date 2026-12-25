"use client";

import { useState } from "react";

const AVATAR_COLORS = ["#ffa36b", "#f0c75e", "#86d65a", "#5fd0c0", "#7ea6f5", "#b3a2ee", "#f2a0c4"];

/** Profile picture; without one (or when its link has expired) a round initial in a pastel colour picked from the name. */
export function Avatar({ name, src, size = 36 }: { name: string; src?: string | null; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src) {
    // The picture can fail before React is listening, so the ref looks once more when it is on the page.
    // onLoad, also when empty, tells React not to hold up a page change until the picture is there.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} referrerPolicy="no-referrer" ref={(el) => { if (el?.complete && !el.naturalWidth) setBroken(src); }} onLoad={() => {}} onError={() => setBroken(src)} style={{ width: size, height: size }} className="private shrink-0 rounded-full bg-fill object-cover" />;
  }
  const clean = name.replace(/^@/, "");
  const hue = AVATAR_COLORS[[...clean].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.42, background: hue }} className="private inline-grid shrink-0 place-items-center rounded-full font-semibold uppercase text-on-accent">
      {clean[0] || "?"}
    </span>
  );
}
