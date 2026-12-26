import { requireOwner } from "@/lib/auth";
import { Suspense } from "react";
import { HealthAlert, HealthSummary } from "@/components/health";
import { LinkButton } from "@/components/nav";
import { UpdateNotice } from "@/components/update";
import { updateStatus } from "@/lib/update";
import { ReelWarning } from "./reel-warning";
import { db } from "@/lib/supabase/admin";
import { Private } from "@/components/private";
import { archivedIds } from "@/lib/archive";
import { FunnelCard } from "@/components/funnel";
import { loadFunnels } from "@/lib/funnel";
import { Fold } from "@/components/fold";
import { OverviewActivity } from "@/components/overview-activity";
import { chosenMeasures } from "@/lib/overview-choice";
import { loadActivity } from "@/lib/activity";
import { TIME_ZONE } from "@/lib/timezone";
import type { Automation } from "@/lib/types";
import { perAutomation } from "@/lib/stats";

export const dynamic = "force-dynamic";

export default async function Overview() {
  await requireOwner();
  const [byAuto, { data: allAutomations }, archived, { count: withEmail }, { count: contacts }, { data: errors }] = await Promise.all([
    perAutomation(),
    db().from("automations").select("*").order("created_at"),
    archivedIds(),
    db().from("contacts").select("id", { count: "exact", head: true }).not("email", "is", null),
    db().from("contacts").select("id", { count: "exact", head: true }),
    db().from("events").select("created_at, meta").eq("type", "error").order("created_at", { ascending: false }).limit(5),
  ]);

  const automations = (allAutomations || []).filter((a) => !archived.has(a.id));

  const list = [...automations].sort((a, b) => Number(b.active) - Number(a.active)); // live ones first

  return (
    <div className="mx-auto max-w-[880px] space-y-4">
      <div className="mb-5 space-y-3">
        <h1 className="page-title">Overview</h1>
        <HealthSummary />
      </div>

      <Suspense fallback={null}><Update /></Suspense>
      <HealthAlert />
      <Suspense fallback={null}><ReelWarning /></Suspense>

      <section data-tour="activity" className="card p-5">
        <Suspense fallback={<Waiting className="min-h-[340px]" />}>
          <Activity list={(allAutomations || []) as Automation[]} archived={archived} />
        </Suspense>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <Suspense fallback={<Waiting className="card min-h-[420px] p-5" />}>
          <Funnels list={list as Automation[]} />
        </Suspense>

        <div className="space-y-4">
          <section className="card p-5">
            <h2 className="card-title mb-1">Automations <span className="text-[16px] font-medium text-muted">all time</span></h2>
            {!list.length && (
              <p className="py-6 text-center text-muted">
                No automations yet.{" "}
                <LinkButton href="/automations/new" className="link inline-flex items-center gap-1.5">Create your first one →</LinkButton>
              </p>
            )}
            <ul>
              {list.slice(0, SHOWN).map((a) => {
                const s = (byAuto.get(a.id) || {}) as Record<string, number>;
                return (
                  <li key={a.id} className="border-t border-line first:border-t-0">
                    <LinkButton href={`/automations/${a.id}`} className="flex items-center gap-3 py-3 transition active:scale-[0.99]">
                      <i aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${a.active ? "bg-green" : "bg-off"}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{a.name}<span className="sr-only">, {a.active ? "live" : "off"}</span></span>
                        <span className="num block truncate text-[13px] text-muted">{many(Number(s.triggered || 0), "trigger")} · {many(Number(s.emails_collected || 0), "email")}</span>
                      </span>
                      <span aria-hidden className="text-[18px] leading-none text-muted">›</span>
                    </LinkButton>
                  </li>
                );
              })}
            </ul>
            {list.length > SHOWN && <LinkButton href="/automations" className="btn btn-sm mt-2">See all {list.length}</LinkButton>}
          </section>

          <LinkButton href="/contacts" className="card flex items-center gap-3 px-5 py-4 transition active:scale-[0.99]">
            <span className="min-w-0 flex-1">
              <b className="block text-[16px] font-semibold">{many(withEmail || 0, "email")} collected</b>
              <span className="block text-[13px] text-muted">from {many(contacts || 0, "contact")}</span>
            </span>
            <span aria-hidden className="text-[18px] leading-none text-muted">›</span>
          </LinkButton>
        </div>
      </div>

      {!!errors?.length && (
        <Fold title="Recent errors" detail={`last one ${new Date(errors[0].created_at).toLocaleString("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`}>
          <ul className="space-y-2 text-sm">
            {errors.map((e, i) => (
              <li key={i} className="break-words rounded-2xl bg-red/10 px-4 py-3 text-red">
                <span className="mb-0.5 block text-[12px] text-muted">{new Date(e.created_at).toLocaleString("en-GB", { timeZone: TIME_ZONE })}</span>
                {(e.meta as { where?: string })?.where}: <Private>{String((e.meta as { message?: string })?.message).slice(0, 200)}</Private>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

const Waiting = ({ className }: { className: string }) => <div className={`grid place-items-center ${className}`}><span className="spinner" aria-label="Loading" /></div>;

async function Activity({ list, archived }: { list: Automation[]; archived: Set<string> }) {
  const [data, measures] = await Promise.all([loadActivity(list, archived), chosenMeasures()]);
  return <OverviewActivity {...data} saved={measures} />;
}

const SHOWN = 5;
const many = (n: number, what: string) => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;

async function Update() {
  const status = await updateStatus().catch(() => null); // never in the way of the numbers
  return status && <UpdateNotice status={status} />;
}

async function Funnels({ list }: { list: Automation[] }) {
  if (!list.length) return null;
  return <FunnelCard data={await loadFunnels([...list].sort((a, b) => Number(b.active) - Number(a.active)))} choose />;
}
