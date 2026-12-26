import { requireOwner } from "@/lib/auth";
import { EmptyState } from "@/components/empty-state";
import { LinkButton } from "@/components/nav";
import { BinButton, RestoreButton } from "@/components/remove-automation";
import { archivedIds } from "@/lib/archive";
import { withTriggers } from "@/lib/triggers";
import { db } from "@/lib/supabase/admin";
import type { Automation } from "@/lib/types";
import { gets, when } from "../describe";

export const dynamic = "force-dynamic";

export default async function Archived() {
  await requireOwner();
  const [{ data }, archived] = await Promise.all([db().from("automations").select("*").order("created_at", { ascending: false }), archivedIds()]);
  const list = await withTriggers(db(), ((data || []) as Automation[]).filter((a) => archived.has(a.id)));
  return (
    <div className="space-y-4">
      <LinkButton href="/automations" className="card inline-flex h-10 items-center gap-1 !rounded-full pl-2.5 pr-4 text-[15px] font-medium transition active:scale-95">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
        Automations
      </LinkButton>
      <div>
        <h1 className="page-title">Archived</h1>
        <p className="mt-1 text-[15px] text-muted">These are off. A restored automation comes back turned off, so you decide when it goes live.</p>
      </div>
      {!list.length && (
        <div className="card">
          <EmptyState icon="📦" title="Nothing archived" text="Archive an automation with the bin on its card. You can bring it back from here." />
        </div>
      )}
      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {list.map((a) => (
          <li key={a.id} className="card flex min-w-0 flex-col gap-4 p-5">
            <h2 className="card-title break-words">{a.name}</h2>
            <ul className="space-y-1.5 text-[15px]">
              <li className="flex gap-2.5"><span aria-hidden>💬</span><span className="min-w-0 break-words">{when(a)}</span></li>
              <li className="flex gap-2.5"><span aria-hidden>📩</span><span className="min-w-0 break-words">{gets(a)}</span></li>
            </ul>
            <div className="mt-auto flex flex-wrap items-center gap-2">
              <RestoreButton id={a.id} />
              <BinButton id={a.id} name={a.name} archived />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
