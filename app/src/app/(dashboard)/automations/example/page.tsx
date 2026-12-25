import { FunnelCard } from "@/components/funnel";
import { BackToAutomations, Morph } from "@/components/morph";
import { requireOwner } from "@/lib/auth";
import { exampleGets, exampleWhen } from "@/lib/example";
import { loadExample } from "@/lib/example-load";
import { EditExample } from "./edit";

export const dynamic = "force-dynamic";

/** Results of the dummy automation, for showing the app in a video. */
export default async function Example() {
  await requireOwner();
  const { settings, data, reels } = await loadExample();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <BackToAutomations />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title min-w-0 break-words"><Morph name="title-example"><span className="block w-fit">{settings.name}</span></Morph></h1>
        <EditExample settings={settings} reels={reels} shown={Object.keys(data.posts)} totals={data.automations[0].funnels[0].stages.map((s) => s.value ?? 0)} />
      </div>
      <p className="px-1 text-[15px] text-muted">{exampleWhen(settings)}. {exampleGets(settings)}.</p>
      <FunnelCard data={data} title="Results" dummy />
    </div>
  );
}
