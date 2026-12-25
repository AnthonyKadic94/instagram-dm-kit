import { requireOwner } from "@/lib/auth";
import { notFound } from "next/navigation";
import { BackToAutomations, Morph } from "@/components/morph";
import { LinkButton } from "@/components/nav";
import { db } from "@/lib/supabase/admin";
import type { Automation } from "@/lib/types";
import { VIEW_BUTTON } from "../view-button";
import { ResultsView } from "../results-view";

export const dynamic = "force-dynamic";

export default async function Results(props: PageProps<"/automations/[id]/results">) {
  await requireOwner();
  const { id } = await props.params;
  const { reel } = await props.searchParams; // came from this reel on Posts & Reels
  const { data } = await db().from("automations").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const a = data as Automation;
  return (
    <div className="mx-auto max-w-[1040px] space-y-5">
      <BackToAutomations reel={typeof reel === "string" && /^\w+$/.test(reel) ? reel : undefined} />
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-3">
        <h1 className="page-title min-w-0 break-words md:mr-3"><Morph name={`title-${a.id}`}><span className="block w-fit">{a.name}</span></Morph></h1>
        <span className="flex shrink-0 items-center gap-3">
          <span className={`badge ${a.active ? "bg-green/40" : "bg-fill text-muted"}`}>{a.active ? "Live" : "Off"}</span>
          <LinkButton href={`/automations/${a.id}`} className={VIEW_BUTTON}>Edit automation</LinkButton>
        </span>
      </div>
      <ResultsView a={a} />
    </div>
  );
}
