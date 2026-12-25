"use client";

import { useState } from "react";
import type { SharedItem } from "@/lib/shared";
import { Avatar } from "./avatar";

export type SharedProfile = { username: string; name?: string; picture?: string; followers?: number };

const CARD = "block w-[220px] max-w-full overflow-hidden rounded-[18px] border border-line bg-solid text-ink transition active:scale-[0.98]";
const LABEL = { reel: "Reel", post: "Post", image: "Photo", video: "Video", audio: "Voice message", file: "File" };

/** Preview of something shared in a DM, like Instagram shows it. Tap to open it. */
export function SharedCard({ item, profile }: { item: SharedItem; profile?: SharedProfile }) {
  const [broken, setBroken] = useState(false);

  if (item.kind === "profile") {
    const followers = profile?.followers;
    return (
      <a href={item.url} target="_blank" rel="noopener noreferrer" className={`${CARD} !w-[260px]`}>
        <span className="flex items-center gap-3 p-3">
          <Avatar name={item.username} src={profile?.picture} size={44} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold">@{item.username}</span>
            {profile?.name && <span className="block truncate text-[13px] text-muted">{profile.name}</span>}
            {typeof followers === "number" && <span className="block text-[12px] text-muted">{new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(followers)} followers</span>}
          </span>
        </span>
        <span className="block border-t border-line py-2 text-center text-[13px] font-medium">View profile</span>
      </a>
    );
  }

  const label = "story" in item && item.story ? "Story" : LABEL[item.kind];
  // Instagram's file links stop working after a while.
  const gone = broken && item.kind !== "reel" && item.kind !== "post";
  if (item.kind === "audio" && !broken) return <audio controls preload="metadata" src={item.url} onError={() => setBroken(true)} className="w-[260px] max-w-full" />;
  if (item.kind === "video" && !broken) return <video controls playsInline preload="metadata" src={item.url} onError={() => setBroken(true)} className="max-h-[320px] w-[220px] max-w-full rounded-[18px] bg-black" />;

  const picture = item.kind === "image" ? item.url : "cover" in item ? item.cover : null;
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className={CARD}>
      {picture && !broken && (
        <span className="relative block aspect-[4/5] bg-fill">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture} alt="" loading="lazy" referrerPolicy="no-referrer" ref={(el) => { if (el?.complete && el.currentSrc && !el.naturalWidth) setBroken(true); }} onError={() => setBroken(true)} className="absolute inset-0 h-full w-full object-cover" />
          {item.kind === "reel" && (
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-black/55">
                <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="#fff" aria-hidden><path d="M7 4.5v15l12-7.5z" /></svg>
              </span>
            </span>
          )}
        </span>
      )}
      <span className="block px-3 py-2.5">
        <span className="block text-[13px] font-semibold">{label}{gone ? " (may have expired)" : ""}</span>
        {item.title && <span className="line-clamp-2 break-words text-[13px] text-muted">{item.title}</span>}
        <span className="mt-1 block text-[13px] font-medium underline underline-offset-2">{item.kind === "reel" || item.kind === "post" ? "Open in Instagram" : "Open"}</span>
      </span>
    </a>
  );
}
