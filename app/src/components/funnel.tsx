"use client";

import { useMemo, useRef, useState } from "react";
import type { FunnelData, FunnelSet } from "@/lib/funnel";
import { ActivityCard } from "./activity";
import { aboutStage, during, together, PERIODS, type Period } from "@/lib/funnel-shape";
import { FunnelRibbon, stageColor } from "./funnel-ribbon";
import { Morph } from "./morph";
import { LinkButton } from "./nav";

/** Funnel with pills to choose one reel and a period, and on the Overview also one to choose the automation. */
export function FunnelCard({ data, title = "Funnel", choose, dummy }: { data: FunnelSet; title?: string; /** Made-up numbers: says so in the corner. */ dummy?: boolean; /** Overview: pick the automation here. */ choose?: boolean }) {
  const [auto, setAuto] = useState(choose ? "" : data.automations[0]?.id); // "" = all automations together
  const [reel, setReel] = useState("");
  const [part, setPart] = useState<string | null>(null); // the part of the funnel in the chart; null = everything
  const [period, setPeriod] = useState<Period | "">(""); // "" = all time
  const [graph, setGraph] = useState<Period>("month"); // the chart below follows the funnel, and can also be set on its own
  const chart = useRef<HTMLDivElement>(null);
  const about = useRef<HTMLDivElement>(null); // what the chosen part means
  const all = useMemo<FunnelData | null>(() => (choose && data.automations.length ? { id: "", name: "Automations", active: true, ...together(data.automations) } : null), [choose, data]);
  const a = data.automations.find((x) => x.id === auto) || all || data.automations[0];
  if (!a) return null;
  const reels = a.funnels.filter((f) => f.key);
  const now = a.funnels.find((f) => f.key === reel) || a.funnels[0];
  const post = now.key ? data.posts[now.key] : null;
  const pill = "input max-w-full truncate !rounded-full !py-2 !pl-4 !text-[14px] font-medium";
  const pick = (key: string) => {
    setPart(part === key ? null : key);
    if (part !== key) (choose ? about : chart).current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const stages = during(now.stages, period);
  const chosen = PERIODS.find((p) => p.key === period);
  const at = stages.findIndex((s) => s.key === part);
  // Views per period exist once the app has counted them on all those days.
  const later = chosen && !dummy && stages[0].key === "views" && stages[0].value === null && now.stages[0].value !== null;
  const ready = later && data.viewsSince ? new Date(Date.parse(`${data.viewsSince}T12:00:00Z`) + (chosen.days - 1) * 86_400_000).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }) : null;
  const when = (
    <select aria-label="Period" className={`${pill} !w-auto shrink-0 [field-sizing:content]`} value={period} onChange={(e) => { const p = e.target.value as Period | ""; setPeriod(p); setGraph(p || "month"); }}>
      <option value="">All time</option>
      {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
    </select>
  );
  const card = (
    <section data-shared={choose ? undefined : a.id} className="card space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="card-title">{title} <span className="text-[16px] font-medium text-muted">{chosen ? chosen.label.toLowerCase() : "all time"}</span></h2>
        {dummy && <DummyBadge />}
      </div>
      {/* On the Overview the two pills on top are together as wide as the one below. */}
      <div className={choose ? "grid w-fit max-w-full grid-cols-[minmax(0,1fr)] gap-2" : "flex flex-wrap gap-2"}>
        {choose && (
          <div className="flex gap-2">
            <select aria-label="Automation" className={`${pill} !w-auto min-w-0 flex-1`} value={a.id} onChange={(e) => { setAuto(e.target.value); setReel(""); }}>
              <option value="">Automations</option>
              {data.automations.map((x) => <option key={x.id} value={x.id}>{x.name}{x.active ? "" : " (off)"}</option>)}
            </select>
            {when}
          </div>
        )}
        {reels.length > 0 && (
          <select aria-label="Reel" className={`${pill} ${choose ? "" : "!w-auto"}`} value={now.key} onChange={(e) => setReel(e.target.value)}>
            <option value="">{reels.length === 1 ? "All reels" : `All reels (${reels.length})`}</option>
            {reels.map((f, i) => <option key={f.key} value={f.key}>{i + 1}. {cut(data.posts[f.key]?.title || "Reel")}</option>)}
          </select>
        )}
        {!choose && when}
      </div>
      {post && (
        <div key={now.key} className="inset fade-in flex items-center gap-3 p-3">
          <span className="h-24 w-[72px] shrink-0 overflow-hidden rounded-xl bg-off">{post.image && <img src={post.image} alt="" loading="lazy" className="h-full w-full object-cover" />}</span>
          <span className="min-w-0">
            <span className="line-clamp-3 break-words text-[14px] font-medium leading-snug">{post.title}</span>
            {post.permalink && <a href={post.permalink} target="_blank" rel="noopener noreferrer" className="link mt-1 inline-block text-[13px]">Open on Instagram ↗</a>}
          </span>
        </div>
      )}
      <FunnelRibbon key={a.id} stages={stages} picked={part} onPick={pick} action={choose ? "Explain" : "Explain and show per day"} />
      <div ref={about} aria-live="polite" className="scroll-mb-28 space-y-4">
        {at >= 0 ? (
          <p key={part} className="inset fade-in p-3.5 text-[14px] leading-snug">
            <span className="block font-semibold">{stages[at].label}</span>
            {later && !at ? `Instagram only tells the total views, so the app counts them per day itself. ${ready ? `For this period they show from ${ready}.` : ""}` : aboutStage(stages[at], period)}
          </p>
        ) : <p className="text-[13px] text-muted">Tap a part to see what it means.</p>}
      </div>
      {!a.id && data.automations.length > 1 && <p className="text-[12px] leading-snug text-muted">{a.comment ? "All automations on your reels together" : "All automations together"}, with the steps they share.</p>}
      {at < 0 && a.comment && !dummy && <p className="text-[12px] leading-snug text-muted">{now.stages[0].value === null ? "Instagram gives no views for this. " : later ? `Instagram only tells the total views, so the app counts them per day itself. ${ready ? `For this period they show from ${ready}. ` : ""}` : chosen ? "What happened in this period. " : `Views count from the day a reel was posted, the rest from the day ${a.id ? "this" : "an"} automation started. `}Conversion is how many went on to the next step.</p>}
      {choose && a.id && <LinkButton href={`/automations/${a.id}/results`} className="btn btn-sm">See results</LinkButton>}
    </section>
  );
  if (choose) return card;
  return (
    <>
      <Morph name={`card-${a.id}`}>{card}</Morph>
      <div ref={chart} className="scroll-mb-28 scroll-mt-4">
        <ActivityCard days={data.days} parts={now.daily} reel={now.key} part={at < 0 ? null : part} setPart={setPart} color={at < 0 ? null : stageColor(at, stages.length)} dummy={dummy} period={graph} setPeriod={setGraph} />
      </div>
    </>
  );
}

export const DummyBadge = () => <span className="shrink-0 rounded-full bg-fill px-2.5 py-1 text-[11px] font-medium leading-none text-muted">Dummy data</span>;

const cut = (s: string) => (s.length > 34 ? `${s.slice(0, 33).trimEnd()}…` : s);
