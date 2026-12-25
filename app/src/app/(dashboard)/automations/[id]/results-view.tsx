import { FunnelCard } from "@/components/funnel";
import { loadFunnels } from "@/lib/funnel";
import type { Automation } from "@/lib/types";
import { gets, when } from "../describe";

/** The results of one automation. Shown on its own page (from a card) and inside the editor (See results). */
export async function ResultsView({ a }: { a: Automation }) {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <p className="px-1 text-[15px] text-muted">{when(a)}. {gets(a)}.</p>
      <FunnelCard data={await loadFunnels([a], true)} title="Results" />
    </div>
  );
}
