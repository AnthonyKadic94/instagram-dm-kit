/* eslint-disable @typescript-eslint/no-explicit-any */
/* Breaks each part of the setup on purpose and checks that the health check names it (fake DB, mocked Instagram). */
import assert from "node:assert/strict";
import { tables } from "./fake-db";
import { runHealth } from "../src/lib/health";
import { clearCredsCache } from "../src/lib/instagram";
import { directSteps } from "../src/lib/types";

Object.assign(process.env, { APP_URL: "https://app.test", IG_VERIFY_TOKEN: "v", IG_APP_SECRET: "s" });
delete process.env.RESEND_API_KEY;
delete process.env.IG_ACCESS_TOKEN;
delete process.env.IG_USER_ID;

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ALL = ["comments", "messages", "messaging_postbacks", "messaging_referral", "live_comments"];
const PERMS = ["instagram_basic", "instagram_manage_comments", "instagram_manage_messages"];
let ig: { me?: Response; perms: string[]; fields: string[]; comments: any[]; hook: number; link: number; offline?: boolean };
const err = (status: number, code: number, message = "x") => new Response(JSON.stringify({ error: { message, code } }), { status });

globalThis.fetch = (async (input: any) => {
  const url = new URL(String(input));
  if (url.host === "app.test") return ig.hook === 200 ? new Response(url.searchParams.get("hub.challenge")) : new Response("no", { status: ig.hook });
  if (url.host === "maps.test") return new Response("page", { status: ig.link });
  if (ig.offline) throw new TypeError("fetch failed");
  if (ig.me) return ig.me.clone();
  const p = url.pathname;
  if (p.endsWith("/permissions")) return Response.json({ data: PERMS.map((x) => ({ permission: x, status: ig.perms.includes(x) ? "granted" : "declined" })) });
  if (p.endsWith("/subscribed_apps")) return Response.json({ data: [{ subscribed_fields: ig.fields }] });
  if (p.endsWith("/comments")) return Response.json({ data: ig.comments });
  if (p.endsWith("/BIZ")) return Response.json({ id: "BIZ", username: "mybiz" });
  return err(400, 100, "unexpected " + p);
}) as typeof fetch;

function reset() {
  clearCredsCache();
  ig = { perms: PERMS, fields: ALL, hook: 200, link: 200, comments: [{ id: "c1", text: "Map please", timestamp: ago(60), username: "fan" }] };
  const steps = directSteps() as any[];
  steps[0] = { ...steps[0], text: "Here you go", button: "Open", button_action: "link", link_url: "https://maps.test/x" };
  tables.settings = [{ id: 1, ig_user_id: "BIZ", ig_username: "mybiz", access_token: "tok", global_pause: false }];
  tables.automations = [{ id: "a1", name: "Map", active: true, trigger_type: "comment", keywords: ["map please"], match_mode: "exact", media_id: "M1", steps: steps.slice(0, 1), updated_at: ago(600) }];
  tables.events = [{ type: "comment_received", created_at: ago(60), meta: { comment_id: "c1" } }];
  tables.webhook_events = [];
  tables.runs = [{ status: "completed", started_at: ago(60) }];
}
const bad = async () => {
  const { checks } = await runHealth();
  for (const c of checks) if (c.status === "broken" || c.status === "warn") assert.ok(c.problem && c.steps?.length, `${c.id} explains the problem and the steps`);
  return checks.filter((c) => c.status === "broken" || c.status === "warn").map((c) => `${c.id}:${c.status}`);
};
const expect = async (what: string, want: string[], change: () => void) => {
  reset();
  change();
  assert.deepEqual(await bad(), want, what);
};

await expect("everything works", [], () => {});
reset();
assert.deepEqual((await runHealth()).checks.map((c) => c.id), ["database", "connection", "permissions", "subscription", "comments", "webhook", "queue", "runs", "automations"], "all nine checks are listed");
await expect("token revoked", ["connection:broken"], () => { ig.me = err(401, 190, "Invalid OAuth access token"); });
await expect("no token saved", ["connection:broken"], () => { tables.settings[0].access_token = null; });
await expect("Instagram offline is only a warning", ["connection:warn"], () => { ig.offline = true; });
await expect("rate limit is only a warning", ["connection:warn"], () => { ig.me = err(400, 4); });
await expect("permission removed", ["permissions:broken"], () => { ig.perms = PERMS.slice(0, 2); });
await expect("not subscribed", ["subscription:broken"], () => { ig.fields = ["messages"]; });
await expect("webhook address down", ["webhook:broken"], () => { ig.hook = 500; });
await expect("dead link", ["link-a1:broken"], () => { ig.link = 404; });
await expect("link behind a login is fine", [], () => { ig.link = 403; });
await expect("paused", ["pause:warn"], () => { tables.settings[0].global_pause = true; });
await expect("live but incomplete", ["flow-a1:broken"], () => { tables.automations[0].steps[0].link_url = ""; });
await expect("switched off automations don't count", [], () => { ig.link = 404; tables.automations[0].active = false; });

const missed = { id: "c2", text: "map please!", timestamp: ago(30), username: "fan2" };
await expect("keyword comment never arrived", ["comments:broken"], () => { ig.comments.push(missed); });
await expect("too fresh, own, other text, or from before the last change", [], () => {
  ig.comments.push({ ...missed, timestamp: ago(1) }, { ...missed, id: "c3", username: "mybiz" }, { ...missed, id: "c4", text: "nice" }, { ...missed, id: "c5", timestamp: ago(700) });
});
await expect("stuck in our queue, so not reported as missed too", ["queue:broken"], () => {
  ig.comments.push(missed);
  tables.webhook_events = [{ id: 1, processed_at: null, received_at: ago(30), error: "boom", payload: { entry: [{ changes: [{ value: { id: "c2" } }] }] } }];
});
await expect("last DMs failed", ["runs:broken"], () => { tables.runs = [1, 2].map((m) => ({ status: "failed", error: "nope", started_at: ago(m) })); });
await expect("one failed, newer ones fine", ["runs:warn"], () => { tables.runs.push({ status: "failed", error: "nope", started_at: ago(90) }); });

console.log("✅ all health assertions passed");
