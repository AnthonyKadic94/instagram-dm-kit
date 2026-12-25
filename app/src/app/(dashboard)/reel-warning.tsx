import Link from "next/link";
import { archivedIds } from "@/lib/archive";
import { quoted, unanswered } from "@/lib/caption";
import { db } from "@/lib/supabase/admin";
import { listMedia } from "@/lib/instagram";
import { PendingDot } from "@/components/nav";

/** Overview: reels whose caption asks for a comment that nothing answers. Opens the list of these reels. */
export async function ReelWarning() {
  const [media, { data: autos }, archived] = await Promise.all([
    listMedia(50).catch(() => []),
    db().from("automations").select("id,name,media_id,active,keywords,match_mode").eq("trigger_type", "comment"),
    archivedIds(),
  ]);
  const live = (autos || []).filter((a) => a.active && !archived.has(a.id));
  const open = media.flatMap((m) => { const u = unanswered(m, live); return u ? [{ m, u }] : []; });
  if (!open.length) return null;
  const words = [...new Map(open.flatMap((o) => o.u.words).map((w) => [w.toLowerCase(), w])).values()];
  const reels = open.every((o) => o.m.media_product_type === "REELS");
  const what = `${open.length} ${reels ? "reel" : "post"}${open.length === 1 ? "" : "s"}`;
  return (
    <Link href="/posts?show=unanswered" className="fade-in flex items-center gap-3 rounded-[28px] border-2 border-red bg-solid p-4 transition active:scale-[0.99]">
      <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-red text-[17px] font-bold text-white">!</span>
      <span className="min-w-0 flex-1">
        <b className="block text-[16px] font-semibold leading-snug">{what} without a live automation</b>
        <span className="block break-words text-[14px] text-muted">
          The caption asks people to comment {quoted(words.slice(0, 3))}{words.length > 3 ? ` and ${words.length - 3} more` : ""}, but nobody gets a DM.
        </span>
      </span>
      <PendingDot />
      <span aria-hidden className="text-[20px] text-muted">›</span>
    </Link>
  );
}
