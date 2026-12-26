import { requireOwner } from "@/lib/auth";
import { TIME_ZONE } from "@/lib/timezone";
import { EmptyState } from "@/components/empty-state";
import { mediaIds } from "@/lib/types";
import { db } from "@/lib/supabase/admin";
import { listMedia, listViews, type IgMedia } from "@/lib/instagram";
import { pct, perAutomation, perMedia, ran } from "@/lib/stats";
import { LinkButton } from "@/components/nav";
import { archivedIds } from "@/lib/archive";
import { quoted, unanswered } from "@/lib/caption";
import { AddHere } from "./add-here";
import { Results, ResultsSwitch } from "./results-switch";

export const dynamic = "force-dynamic";

export default async function Posts(props: PageProps<"/posts">) {
  await requireOwner();
  const only = (await props.searchParams).show === "unanswered";
  // Instagram (cached), stats and automations load at the same time.
  const [mediaResult, views, stats, { data: allAutos }, archived, perAuto] = await Promise.all([
    listMedia(50).then(
      (media) => ({ media, error: null as string | null }),
      (e: unknown) => ({ media: [] as IgMedia[], error: e instanceof Error ? e.message : String(e) }),
    ),
    listViews(50).catch(() => ({}) as Record<string, number>),
    perMedia(),
    db().from("automations").select("id,name,media_id,active,keywords,match_mode").eq("trigger_type", "comment"),
    archivedIds(),
    perAutomation(),
  ]);
  const { media, error } = mediaResult;
  const autos = (allAutos || []).filter((a) => !archived.has(a.id));
  const open = new Map(media.flatMap((m) => { const u = unanswered(m, autos); return u ? [[m.id, u] as const] : []; }));
  const shown = only ? media.filter((m) => open.has(m.id)) : media;
  const anyPost = autos.filter((a) => !a.media_id && a.active);

  const seen = (a: { id: string }) => ran(perAuto.get(a.id)); // has results to show
  return (
    <ResultsSwitch>
      {!error && !views && <p className="text-[13px] text-muted">Views show “–” because Instagram needs one extra permission for them (instagram_manage_insights).</p>}
      {error && <div className="rounded-2xl bg-orange/15 px-4 py-3 text-sm">Couldn&apos;t load posts from Instagram: {error}</div>}
      {!error && !media.length && (
        <div className="card">
          <EmptyState icon="🎬" title="No posts yet" text="Publish a reel or post on Instagram. It shows up here within a few minutes, and then you can add an automation to it." />
        </div>
      )}
      {only ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-fill px-4 py-3 text-[14px]">
          <span>{open.size ? `${open.size} ${open.size === 1 ? "post asks" : "posts ask"} for a comment that gets no answer.` : error ? "" : "All good: every caption that asks for a comment has a live automation."}</span>
          <LinkButton href="/posts" className="btn btn-sm">Show all posts</LinkButton>
        </div>
      ) : open.size > 0 && (
        <LinkButton href="/posts?show=unanswered" className="flex items-center gap-2.5 rounded-2xl bg-red/10 px-4 py-3 text-[14px] font-medium text-red transition active:scale-[0.99]">
          <span className="min-w-0 flex-1">{open.size} {open.size === 1 ? "post asks" : "posts ask"} for a comment that gets no answer</span>
          <span aria-hidden>Show ›</span>
        </LinkButton>
      )}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((m) => {
          const alert = open.get(m.id);
          const s = stats.get(m.id) || {};
          const own = autos.filter((a) => mediaIds(a).includes(m.id)).sort((a, b) => Number(b.active) - Number(a.active)); // live ones first
          const matched = s.keyword_matched || 0;
          const main = own[0] ?? anyPost[0]; // whose results this reel shows
          const live = own.some((a) => a.active) || anyPost.length > 0;
          return (
            <div key={m.id} id={`reel-${m.id}`} className={`card flex min-w-0 scroll-mt-6 flex-col overflow-hidden ${live ? "ring-2 ring-green" : alert ? "ring-2 ring-red" : ""}`}>
              <a href={m.permalink} target="_blank" className="relative m-1.5 mb-0 block aspect-[4/3] overflow-hidden rounded-[22px] bg-fill sm:m-2 sm:mb-0 sm:aspect-[4/5]">
                <img src={m.thumbnail_url || m.media_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                <span className="badge absolute bottom-1.5 left-1.5 bg-tint/85 px-2 text-[11px] backdrop-blur sm:bottom-2.5 sm:left-2.5 sm:px-2.5 sm:text-[12px]">{m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : "Post"}</span>
                {live && <span className="badge absolute right-1.5 top-1.5 gap-1.5 bg-tint/90 px-2 text-[11px] backdrop-blur sm:right-2.5 sm:top-2.5 sm:px-2.5 sm:text-[12px]"><i aria-hidden className="live-dot h-2 w-2 rounded-full bg-green" />Live</span>}
              </a>
              <div className="flex flex-1 flex-col gap-2 p-2.5 sm:gap-3 sm:p-4">
                <div>
                  {alert && <p className="mb-2 rounded-xl bg-red/10 px-2.5 py-2 text-[12px] font-medium leading-snug text-red [overflow-wrap:anywhere] sm:text-[13px]">Asks to comment {quoted(alert.words)}, but no live automation answers it.</p>}
                  <p className="truncate text-[13px] font-medium leading-snug sm:text-[15px]">{/* one line: Instagram captions can hold line breaks that ignore "truncate" */ m.caption?.replace(/\s+/g, " ").trim() || <span className="text-muted">(no caption)</span>}</p>
                  <div className="mt-1 hidden text-[12px] text-muted/80 sm:block">
                    {new Date(m.timestamp).toLocaleDateString("en-GB", { timeZone: TIME_ZONE })}
                  </div>
                </div>
                <div>
                  <div className="grid grid-cols-[auto_auto] gap-x-2 gap-y-1 sm:grid-cols-4 sm:gap-1.5 sm:text-center">
                    <Stat label="Views" v={views?.[m.id]} />
                    <Stat label="Likes" v={m.like_count} />
                    <Stat label="Comments" v={m.comments_count} />
                    <Stat label="Shares" v={m.shares_count} />
                  </div>
                  {live && <Results>
                    <p className="pb-1.5 pt-2 text-[11px] leading-tight text-muted sm:pt-3 sm:text-[12px]"><b className="font-semibold text-ink">Automation results</b> since the app was connected</p>
                    <div className="grid grid-cols-[auto_auto] gap-x-2 gap-y-1 sm:grid-cols-4 sm:gap-1.5 sm:text-center">
                      <Stat label="Comments" v={s.comment_received || 0} />
                      <Stat label="Matched" v={matched} />
                      <Stat label="Emails" v={s.email_collected || 0} sub={pct(s.email_collected || 0, matched)} />
                      <Stat label="Clicks" v={s.link_clicked || 0} />
                    </div>
                  </Results>}
                </div>
                <div className="mt-auto space-y-1.5 text-[12px] sm:text-[13px]">
                  {own.map((a) => (
                    <LinkButton key={a.id} href={`/automations/${a.id}`} className="flex items-center gap-2 font-medium active:opacity-70">
                      <i className={`h-2 w-2 shrink-0 rounded-full ${a.active ? "bg-green" : "bg-muted/40"}`} />
                      <span className="min-w-0">
                        <span className="block truncate sm:whitespace-normal">{a.name}</span>
                        <span className="block font-normal text-muted">{[a.active ? "" : "Off", others(mediaIds(a).length - 1)].filter(Boolean).join(", ")}</span>
                      </span>
                    </LinkButton>
                  ))}
                  {!alert && !own.length && anyPost.length > 0 && <div className="truncate text-muted sm:whitespace-normal">Covered by an “any post” automation: {anyPost.map((a) => a.name).join(", ")}</div>}
                  {alert?.helper && <AddHere id={alert.helper.id} name={alert.helper.name} media={m.id} />}
                  {main && seen(main) && <LinkButton href={`/automations/${main.id}/results?reel=${m.id}`} transitionTypes={["zoom"]} className="btn w-full !bg-white !py-2.5 !text-[15px] !font-semibold !text-on-accent shadow-[0_3px_14px_rgba(20,21,23,0.16)] sm:mt-1">See results</LinkButton>}
                  {own.length > 0 && !seen(main) && <LinkButton href={`/automations/${own[0].id}`} className="btn w-full !bg-white !py-2.5 !text-[15px] !font-semibold !text-on-accent shadow-[0_3px_14px_rgba(20,21,23,0.16)] sm:mt-1">Edit automation</LinkButton>}
                  {own.length ? seen(main) && (
                    <LinkButton href={`/automations/${own[0].id}`} className="btn btn-sm w-full">Edit automation</LinkButton>
                  ) : (
                    <LinkButton href={`/automations/new?media=${m.id}`} className="btn btn-sm w-full sm:mt-1" aria-label="Add automation for this post">
                      + Add automation<span className="hidden sm:-ml-1 sm:inline">for this post</span>
                    </LinkButton>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </ResultsSwitch>
  );
}

/** "also on 2 other posts" for an automation that runs on several. */
const others = (n: number) => (n > 0 ? `also on ${n} other post${n === 1 ? "" : "s"}` : "");

/** 950, 12.3K, 1.2M; "–" when Instagram doesn't tell. */
const short = (n?: number) => (n === undefined || n === null ? "–" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));

function Stat({ label, v, sub }: { label: string; v?: number; sub?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-1 sm:block sm:rounded-2xl sm:bg-fill sm:px-1 sm:py-2">
      <div className="num order-2 text-[11px] font-semibold leading-none sm:text-[17px]">{short(v)}</div>
      <div className="truncate text-[10px] leading-tight text-muted sm:mt-1 sm:whitespace-normal">
        {label}
        {sub && sub !== "–" && <span className="hidden sm:inline"> · {sub}</span>}
      </div>
    </div>
  );
}
