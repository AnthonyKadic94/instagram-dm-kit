import { withAccount } from "@/lib/account-scope";
import { accountOfRow } from "@/lib/accounts";
import { db } from "@/lib/supabase/admin";
import { track } from "@/lib/engine-data";
import { buttonLink, choices, type Step } from "@/lib/types";

/**
 * Tracked link: /r/<runId>?s=<step>&b=<button> logs a click, then redirects to that step's link
 * (or the automation's resource link when the step has none of its own).
 */
export async function GET(req: Request, ctx: RouteContext<"/r/[id]">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const account = await accountOfRow("runs", "id", id);
  return account === null ? new Response("Not found", { status: 404 }) : withAccount(account, () => open(req, id));
}

async function open(req: Request, id: string) {
  const { data: run } = await db().from("runs").select("id, automation_id, contact_id, media_id, data").eq("id", id).maybeSingle();
  if (!run) return new Response("Not found", { status: 404 });
  const { data: a } = await db().from("automations").select("resource_url, steps").eq("id", run.automation_id).single();
  const s = new URL(req.url).searchParams.get("s");
  const step = s !== null && /^\d+$/.test(s) ? (a?.steps as Step[] | undefined)?.[Number(s)] : undefined;
  const other = step && choices(step).find((c) => c.key === new URL(req.url).searchParams.get("b")); // the second or third button
  const target = other ? other.link_url || a?.resource_url : step ? buttonLink(step, a!) : a?.resource_url;
  if (!target) return new Response("Not found", { status: 404 });

  // Link-preview robots are not people: redirect them without counting a click.
  if (!/bot|crawler|spider|facebookexternalhit|facebookcatalog/i.test(req.headers.get("user-agent") || "")) {
    const meta = { automation_id: run.automation_id, contact_id: run.contact_id, run_id: run.id, media_id: run.media_id };
    await track("link_clicked", meta);
    // Here the link is the opening DM's button, so the first click also counts as "opened".
    if (step?.type === "opening_dm" && !choices(step).some((c) => c.action === "next") && !run.data?.opened) {
      await db().from("runs").update({ data: { ...run.data, opened: true } }).eq("id", run.id);
      await track("opened", meta);
    }
  }
  return Response.redirect(target, 302);
}
