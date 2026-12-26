import { requireOwner } from "@/lib/auth";
import { LinkButton, PillLinks } from "@/components/nav";
import { EmptyState } from "@/components/empty-state";
import { LiveToggle } from "@/components/live-toggle";
import { SubmitButton } from "@/components/submit-button";
import { db } from "@/lib/supabase/admin";
import { complete, MISSING, missingSetup, ownerDetails } from "@/lib/details";
import { senderReady } from "@/lib/email";
import { listMedia, type IgMedia } from "@/lib/instagram";
import { mediaIds, needsReel, REEL_FIRST, type Automation } from "@/lib/types";
import { perAutomation, ran } from "@/lib/stats";
import { duplicateAutomation, toggleAutomation } from "../actions";
import { BinButton } from "@/components/remove-automation";
import { archivedIds } from "@/lib/archive";
import { CLASH_SHORT, clashOf } from "@/lib/clash";
import { addTriggers, otherTriggers } from "@/lib/triggers";
import { gets, when } from "./describe";
import { ExampleCard } from "./example/card";
import { AutomationCard, CARD_GRID } from "./card";
import { CardTitle } from "./card-title";
import { TABS_AUTOMATIONS } from "./tabs";

export const dynamic = "force-dynamic";

/** The word people send, as short as possible. */
function word(a: Automation) {
  const any = a.match_mode === "any";
  if (!any && !a.keywords.length) return "No keyword yet";
  if (any && a.also?.length) return "Any text";
  if (any) return a.trigger_type === "comment" ? "Any comment" : a.trigger_type === "ref_link" ? "Your link" : "Any message";
  return `“${a.keywords[0]}”${a.keywords.length > 1 ? ` +${a.keywords.length - 1}` : ""}`;
}
const SYMBOL: Record<string, string> = { comment: "∞", dm_keyword: "✉️", story_reply: "⭕️", ref_link: "🔗" };

export default async function Automations() {
  await requireOwner();
  const [{ data }, stats, media, archived, details, sender, others] = await Promise.all([
    db().from("automations").select("*").order("created_at", { ascending: false }),
    perAutomation(),
    listMedia(50).catch(() => [] as IgMedia[]), // cached; only for the thumbnails
    archivedIds(),
    ownerDetails(db()),
    senderReady(),
    otherTriggers(db()),
  ]);
  const missing = (a: Automation) => missingSetup(a.steps, { details: complete(details), sender });
  /** What has to happen before it can be turned on. */
  const first = (a: Automation) => {
    if (needsReel(a)) return { first: REEL_FIRST };
    const m = missing(a);
    if (m) return { first: MISSING[m].short, href: MISSING[m].href };
    return !a.active && clashOf(a, all.filter((x) => x.active)) ? { first: CLASH_SHORT, href: `/automations/${a.id}` } : {};
  };
  const all: Automation[] = addTriggers((data || []) as Automation[], others);
  const list = all.filter((a) => !archived.has(a.id));
  const put = all.length - list.length;
  return (
    <div className="space-y-4">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title">Automations</h1>
        <LinkButton href="/automations/new" className="btn-primary">+ New automation</LinkButton>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PillLinks options={TABS_AUTOMATIONS} current="automations" />
        {put > 0 && <LinkButton href="/automations/archived" className="btn btn-sm fade-in">Archived ({put})</LinkButton>}
      </div>

      {!list.length && (
        <div className="card">
          <EmptyState icon="⚡" title="No automations yet" text="Pick a reel, choose a keyword and write the DM people get when they comment it.">
            <LinkButton href="/automations/new" className="btn-primary">Create your first automation</LinkButton>
          </EmptyState>
        </div>
      )}

      <ul className={CARD_GRID}>
        {list.map((a) => {
          const s = (stats.get(a.id) || {}) as Record<string, number>;
          const covers = a.trigger_type !== "comment" ? [] : mediaIds(a).map((id, i) => {
            const p = media.find((m) => m.id === id);
            return p ? p.thumbnail_url || p.media_url : i === 0 ? a.media_thumbnail : null;
          });
          return (
            <AutomationCard
              key={a.id}
              id={a.id}
              title={<CardTitle id={a.id} name={a.name} />}
              corner={<LiveToggle active={a.active} action={toggleAutomation.bind(null, a.id)} {...first(a)} bare />}
              covers={covers}
              symbol={needsReel(a) ? <span className="text-[13px] font-medium text-muted">Draft</span> : SYMBOL[a.trigger_type]}
              about={`Edit ${a.name}. ${needsReel(a) ? "Draft, no reel selected yet. " : ""}${when(a)}. ${gets(a)}.`}
              word={word(a)}
              stats={[
                { label: "Triggered", value: Number(s.triggered || 0) },
                { label: "Opened", value: Number(s.opened || 0) },
                { label: "Emails", value: Number(s.emails_collected || 0) },
                { label: "Clicks", value: Number(s.link_clicks || 0) },
              ]}
              open={`/automations/${a.id}`}
              results={ran(s) ? `/automations/${a.id}/results` : null}
            >
              {ran(s) && <LinkButton href={`/automations/${a.id}`} className="btn btn-sm">Edit</LinkButton>}
              <form action={duplicateAutomation.bind(null, a.id)}>
                <SubmitButton className="btn btn-sm" pendingText="Duplicating…">Duplicate</SubmitButton>
              </form>
              <BinButton id={a.id} name={a.name} live={a.active} />
            </AutomationCard>
          );
        })}
        <ExampleCard />
      </ul>
    </div>
  );
}
