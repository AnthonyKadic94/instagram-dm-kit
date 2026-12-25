import { DummyBadge } from "@/components/funnel";
import { Morph } from "@/components/morph";
import { exampleGets, exampleWhen } from "@/lib/example";
import { loadExample } from "@/lib/example-load";
import { AutomationCard } from "../card";
import { EditExample } from "./edit";

/** The dummy automation at the end of the list (see lib/example.ts). */
export async function ExampleCard() {
  const { settings, data, reels } = await loadExample();
  const { automations: [a], posts } = data;
  const totals = a.funnels[0].stages.map((s) => s.value ?? 0);
  const [, triggered, opened, emails, bought] = totals;
  return (
    <AutomationCard
      id="example"
      title={<h2 className="min-w-0 flex-1 pt-0.5 text-[20px] font-bold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]"><Morph name="title-example"><span className="block w-fit">{settings.name}</span></Morph></h2>}
      corner={<DummyBadge />}
      covers={Object.values(posts).map((p) => p.image)}
      about={`Results of ${settings.name}, an example. ${exampleWhen(settings)}. ${exampleGets(settings)}.`}
      word={`“${settings.word}”`}
      stats={[{ label: "Triggered", value: triggered }, { label: "Opened", value: opened }, { label: "Emails", value: emails }, { label: "Bought", value: bought }]}
      open="/automations/example"
      results="/automations/example"
    >
      <EditExample settings={settings} reels={reels} shown={Object.keys(posts)} totals={totals} />
    </AutomationCard>
  );
}
