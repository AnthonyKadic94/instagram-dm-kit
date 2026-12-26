"use client";

import { useEffect, useState } from "react";
import type { IgStory } from "@/lib/instagram";
import { liveStories } from "../../actions";
import { PostPicker, type PickablePost } from "./post-picker";

/** Any story, or the ones that are online now. Asked from Instagram when it opens: a story from a minute ago has to be there. */
export function StoryPicker({ value, onPick }: { value: string[]; onPick: (ids: string[]) => void }) {
  const [online, setOnline] = useState<IgStory[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    liveStories().then((list) => { if (here) { setOnline(list ?? []); setFailed(!list); } }, () => { if (here) { setOnline([]); setFailed(true); } });
    return () => { here = false; };
  }, []);
  if (!online) return <p role="status" className="flex items-center gap-2.5 text-[15px] text-muted"><span className="spinner h-4 w-4" />Looking for your stories…</p>;
  const stories: PickablePost[] = online.map((s) => ({ id: s.id, permalink: s.permalink || "", timestamp: s.timestamp, image: s.thumbnail_url || (s.media_type === "IMAGE" ? s.media_url : undefined), kind: "Story" }));
  for (const id of value) if (!stories.some((s) => s.id === id)) stories.push({ id, permalink: "", kind: "Story", gone: !failed });
  if (!stories.length) {
    return <p className="text-[15px]"><b className="font-medium">Works on any story</b>, now and in the future. <span className="text-muted">{failed ? "Your stories couldn't be loaded, so you can't choose one now." : "To choose one story, post it first."}</span></p>;
  }
  return <PostPicker story posts={stories} value={value} any={!value.length} onPick={onPick} onAny={() => onPick([])} />;
}
