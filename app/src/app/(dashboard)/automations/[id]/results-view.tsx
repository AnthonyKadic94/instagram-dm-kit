import { FunnelCard } from "@/components/funnel";
import { loadFunnels } from "@/lib/funnel";
import { db } from "@/lib/supabase/admin";
import { pathChoices, pathOf, type Automation } from "@/lib/types";
import { gets, when } from "../describe";

/** For each message that splits: how often every button was tapped. */
async function tapped(a: Automation) {
  const count = async (type: string, pick?: string, field = "pick") => {
    const all = db().from("events").select("id", { count: "exact", head: true }).eq("automation_id", a.id).eq("type", type);
    return (await (pick ? all.eq(`meta->>${field}`, pick) : all)).count ?? 0;
  };
  const list = await Promise.all(a.steps.map(async (s, i) => {
    const buttons = await Promise.all(pathChoices(s).map(async (c) => {
      const path = pathOf(s, c.key);
      return { path, label: c.label, count: s.type === "follow_gate" ? await count("follow_confirmed", "true", c.key === "old" ? "already" : "after_gate") : s.type === "newsletter_optin" ? await count(c.key === "yes" ? "newsletter_optin" : "newsletter_declined") : await count("next_tapped", path) };
    }));
    const total = buttons.reduce((n, b) => n + b.count, 0);
    // Whole percentages that are exactly 100 together: what is left after rounding down goes to the largest remainders.
    const shares = buttons.map((b) => Math.floor((b.count / (total || 1)) * 100));
    const order = buttons.map((b, k) => ({ k, rest: ((b.count / (total || 1)) * 100) % 1 })).sort((x, y) => y.rest - x.rest);
    for (let left = 100 - shares.reduce((n, x) => n + x, 0), k = 0; total && k < left; k++) shares[order[k].k]++;
    return { i, buttons: buttons.map((b, k) => ({ ...b, share: shares[k] })), total };
  }));
  return list.filter((x) => x.total > 0);
}

/** The results of one automation. Shown on its own page (from a card) and inside the editor (See results). */
export async function ResultsView({ a }: { a: Automation }) {
  const [funnels, picks] = await Promise.all([loadFunnels([a], true), tapped(a)]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <p className="px-1 text-[15px] text-muted">{when(a)}. {gets(a)}.</p>
      <FunnelCard data={funnels} title="Results" />
      {picks.map(({ i, buttons, total }) => (
        <section key={i} className="card space-y-3 p-5">
          <h2 className="text-[16px] font-semibold">{a.steps[i].type === "follow_gate" ? "Who follows you" : "Which button they tapped"} <span className="font-normal text-muted">in message {i + 1}</span></h2>
          {buttons.map((b) => (
            <div key={b.path} className="space-y-1">
              <p className="flex justify-between gap-3 text-[15px]"><span className="min-w-0 truncate">{b.label}</span><span className="num shrink-0 font-semibold">{b.count.toLocaleString("en")} <span className="font-normal text-muted">{b.share}%</span></span></p>
              <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-fill"><i className="block h-full rounded-full bg-green" style={{ width: `${(b.count / total) * 100}%` }} /></span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
