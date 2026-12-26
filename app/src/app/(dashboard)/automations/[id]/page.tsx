import { requireOwner } from "@/lib/auth";
import { TIME_ZONE } from "@/lib/timezone";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/supabase/admin";
import { listMedia, type IgMedia } from "@/lib/instagram";
import { directSteps, mediaIds, NO_REEL, type Automation } from "@/lib/types";
import { archivedIds } from "@/lib/archive";
import { looseOf } from "@/lib/loose";
import { liveStarters, withTriggers } from "@/lib/triggers";
import { askedWords } from "@/lib/caption";
import { complete, ownerDetails } from "@/lib/details";
import { senderReady } from "@/lib/email";
import { listLibrary } from "@/lib/library";
import { getVisualFlow } from "@/lib/theme";
import Editor from "./editor";
import { ResultsView } from "./results-view";

export const dynamic = "force-dynamic";

export default async function AutomationPage(props: PageProps<"/automations/[id]">) {
  await requireOwner();
  const { id } = await props.params;
  const sp = await props.searchParams;
  let automation: Automation | null = null;
  if (id !== "new") {
    const { data } = await db().from("automations").select("*").eq("id", id).maybeSingle();
    if (!data) notFound();
    [automation] = await withTriggers(db(), [data as Automation]);
  } else if (typeof sp.media === "string") {
    // This post may already have an automation (also one that runs on several posts): open that one, not a blank copy.
    const [{ data }, archived] = await Promise.all([db().from("automations").select("id, media_id, active").eq("trigger_type", "comment"), archivedIds()]);
    const own = (data || []).filter((a) => !archived.has(a.id) && mediaIds(a).includes(sp.media as string));
    const found = own.find((a) => a.active) || own[0];
    if (found) redirect(`/automations/${found.id}`);
  }
  const library = listLibrary().catch(() => []); // links still work without it, only their names are missing
  let media: IgMedia[] = [];
  let mediaError: string | null = null;
  try {
    media = await listMedia(50); // same size as Posts & Reels, so both share one cached copy
  } catch (e) {
    mediaError = e instanceof Error ? e.message : String(e);
  }
  const preselect = typeof sp.media === "string" ? media.find((m) => m.id === sp.media) : undefined;

  const initial: Automation =
    automation ??
    ({
      id: "",
      created_at: "",
      updated_at: "",
      name: preselect ? nameFrom(preselect) : "New automation",
      active: false,
      trigger_type: "comment",
      keywords: askedWords(preselect?.caption), // the caption already says which word to comment
      match_mode: "contains",
      media_id: preselect?.id ?? NO_REEL,
      media_permalink: preselect?.permalink ?? null,
      media_caption: preselect?.caption ?? null,
      media_thumbnail: preselect ? preselect.thumbnail_url || preselect.media_url || null : null,
      public_reply_enabled: true,
      public_replies: ["Just sent it to your DMs 📩", "Check your DMs! 🙌", "Sent! Have a look in your inbox 💌"],
      steps: directSteps(),
      resource_title: "",
      resource_url: "",
      email_subject: "Here's {resource_title} 🎁",
      email_body: "Hey {first_name},\n\nAs promised, here's {resource_title}. Tap the button below to open it.\n\nEnjoy!",
      cooldown_hours: 24,
    } as Automation);

  const [ready, { count }, loose, live, { data: account }] = await Promise.all([
    Promise.all([ownerDetails(db()), senderReady()]).then(([d, sender]) => ({ details: complete(d), sender })),
    automation ? db().from("events").select("id", { count: "exact", head: true }).eq("automation_id", automation.id).eq("type", "keyword_matched") : { count: 0 },
    automation ? looseOf(automation.id) : [],
    liveStarters(db()),
    db().from("settings").select("ig_username").eq("id", 1).maybeSingle(),
  ]);

  // Only once it has run. Loads alongside: the editor doesn't wait for the results.
  const results = automation && !!count && (
    <Suspense fallback={<div className="card mx-auto flex h-96 max-w-3xl items-center justify-center text-muted" role="status" aria-label="Loading the results"><span className="spinner" /></div>}>
      <ResultsView a={automation} />
    </Suspense>
  );
  return <Editor initial={initial} loose={loose} live={live} username={account?.ig_username || "yourname"} media={media} mediaError={mediaError} ready={ready} library={await library} results={results || null} visual={await getVisualFlow()} />;
}

/** "Reel: first words of the caption", cut between words. */
function nameFrom(m: IgMedia) {
  const kind = m.media_product_type === "REELS" ? "Reel" : "Post";
  const line = (m.caption || "").split("\n")[0].trim();
  const short = line.length > 40 ? line.slice(0, 41).replace(/\s+\S*$/, "") : line;
  return short ? `${kind}: ${short}` : `${kind} from ${new Date(m.timestamp).toLocaleDateString("en-GB", { timeZone: TIME_ZONE })}`;
}
