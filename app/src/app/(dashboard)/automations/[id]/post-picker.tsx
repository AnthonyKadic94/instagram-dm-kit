"use client";

import { TIME_ZONE } from "@/lib/timezone";
import { useEffect, useRef, useState } from "react";
import type { IgMedia } from "@/lib/instagram";

export type PickablePost = Pick<IgMedia, "id" | "caption" | "permalink"> & { image?: string; timestamp?: string; kind?: string; /** A story that is no longer online. */ gone?: boolean };

/** Fixed format and time zone, so server and browser always write the same date. */
const day = (t: string) => new Date(t).toLocaleDateString("en-GB", { timeZone: TIME_ZONE });
const time = (t: string) => new Date(t).toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

/**
 * Row of posts. One post: it sits in the centre, larger, with its caption underneath.
 * Several posts: every tap adds or removes one, and the number of chosen ones is underneath.
 * Tapping a chosen post again lets it go, so there can be none: the automation is then a draft. "Any post" is a choice of its own.
 * For stories (story) none chosen means any story.
 */
export function PostPicker({ posts, value: ids, any, onPick, onAny, story }: { story?: boolean; posts: PickablePost[]; value: string[]; /** Runs on every post. */ any: boolean; onPick: (ids: string[]) => void; onAny: () => void }) {
  const [multi, setMulti] = useState(ids.length > 1);
  const parked = useRef<string[]>([]); // the full selection, for when multi-select is switched back on
  const value = ids[0] ?? null;
  const row = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const selected = posts.find((p) => p.id === value);

  useEffect(() => {
    const box = row.current;
    const el = box?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!box || !el || (multi && !first.current)) return; // don't move the row while picking several
    box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: first.current ? "instant" : "smooth" });
    first.current = false;
  }, [value, multi]);

  const pick = (id: string) => {
    if (ids.includes(id)) return onPick(ids.filter((x) => x !== id));
    onPick(multi ? [...ids, id] : [id]);
  };
  const switchMulti = (on: boolean) => {
    if (on) {
      if (value && parked.current.includes(value)) onPick(parked.current);
    } else {
      parked.current = ids;
      if (ids.length > 1) onPick(ids.slice(0, 1));
    }
    setMulti(on);
  };

  const one = story ? "story" : "post", more = story ? "stories" : "posts", when = story ? time : day;
  const page = (dir: number) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.7, behavior: "smooth" });
  const tile = (on: boolean) =>
    `relative h-32 w-24 shrink-0 overflow-hidden rounded-2xl transition-[transform,opacity] duration-300 ${on && multi ? "z-10 mx-1.5 scale-[1.06] ring-[3px] ring-ink ring-offset-2 ring-offset-edge" : on ? "z-10 mx-5 scale-[1.3] shadow-[0_10px_28px_rgba(20,21,23,0.28)] ring-[3px] ring-ink ring-offset-2 ring-offset-edge" : "opacity-70 hover:opacity-100 active:scale-95"}`;

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-[15px] font-medium">On which {multi ? more : one}?</span>
          <label className="flex cursor-pointer items-center gap-2.5 h-9 rounded-full bg-fill pl-4 pr-1.5 text-[14px] font-medium">
            Select multiple
            <input type="checkbox" role="switch" className="switch" checked={multi} onChange={(e) => switchMulti(e.target.checked)} />
          </label>
        </div>
        <div className={`hidden gap-1 ${posts.length > 6 ? "md:flex" : ""}`}>
          {([[-1, `Newer ${more}`, "M15 18l-6-6 6-6"], [1, `Older ${more}`, "M9 18l6-6-6-6"]] as [number, string, string][]).map(([dir, name, d]) => (
            <button key={name} type="button" aria-label={name} onClick={() => page(dir)} className="btn h-9 w-9 !p-0">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
            </button>
          ))}
        </div>
      </div>
      {/* on a phone, half-width padding on both sides lets the first and last post reach the centre too */}
      <div ref={row} role="group" aria-label={`On which ${one}?`} className="no-scrollbar relative -mx-5 flex gap-2 overflow-x-auto px-[calc(50%-48px)] pb-8 pt-10 md:-mx-7 md:px-7">
        <button type="button" role="checkbox" aria-checked={any} onClick={() => (any ? onPick([]) : onAny())} className={`${tile(any)} text-[13px] font-medium ${any ? "bg-ink text-on-ink" : "bg-fill text-ink"}`}>
          {story ? <>Any<br />story</> : <>Any post<br />or reel</>}
        </button>
        {posts.map((p) => (
          <button type="button" role="checkbox" aria-checked={ids.includes(p.id)} aria-label={p.caption?.slice(0, 80) || (story ? `Story${p.timestamp ? ` of ${time(p.timestamp)}` : ""}` : "Post without a caption")} key={p.id} onClick={() => pick(p.id)} className={`${tile(ids.includes(p.id))} bg-fill`}>
            {p.image && <img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover" />}
            {p.gone && <span className="grid h-full place-items-center px-1 text-[12px] font-medium text-muted">No longer online</span>}
            {multi && ids.includes(p.id) && (
              <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-on-ink">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </span>
            )}
            {p.timestamp && <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-4 text-[10px] font-medium text-white">{when(p.timestamp)}</span>}
          </button>
        ))}
      </div>
      {multi && ids.length ? (
        <p role="status" className="text-center text-[15px] font-medium md:text-left">{ids.length === 1 ? `1 ${one} selected. Tap more ${more} to add them.` : `${ids.length} ${more} selected`}</p>
      ) : (
      <div className="inset mx-auto max-w-xl md:mx-0 px-4 py-3">
        {story ? (
          <p className="text-center text-[15px] text-muted">{!selected ? "Works on any story, now and in the future." : selected.gone ? "This story is no longer online. Choose another one, or any story." : `Only works on this story, posted at ${time(selected.timestamp!)}.`}</p>
        ) : selected ? (
          <>
            <div className="mb-1 flex items-center justify-between gap-3 text-[13px] text-muted">
              <span>
                {selected.kind || "Post"}
                {selected.timestamp && ` · ${day(selected.timestamp)}`}
              </span>
              {selected.permalink && <a href={selected.permalink} target="_blank" className="link shrink-0">Open on Instagram ↗</a>}
            </div>
            <p className={`whitespace-pre-line break-words text-[15px] ${openFor === selected.id ? "" : "line-clamp-2"}`}>{selected.caption || "This post has no caption."}</p>
            {(selected.caption?.length || 0) > 120 && (
              <button type="button" className="link mt-1 text-[13px]" onClick={() => setOpenFor(openFor === selected.id ? null : selected.id)}>
                {openFor === selected.id ? "Show less" : "Show the full caption"}
              </button>
            )}
          </>
        ) : (
          <p className="text-center text-[15px] text-muted">{any ? "Works on every post and reel, including new ones." : "No reel selected. Save it as a draft now, and select the reel once it is online."}</p>
        )}
      </div>
      )}
    </div>
  );
}
