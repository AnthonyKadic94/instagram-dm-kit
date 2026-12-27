/* eslint-disable @typescript-eslint/no-explicit-any */
/* Several Instagram accounts in one app: nothing of one ever reaches the other. */
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { tables } from "./fake-db";
import { files, state as store } from "./fake-storage";
import { scopedFetch, scopeRequest, withAccount } from "../src/lib/account-scope";
import { accountOfInstagram, accountOfRow, accounts, forgetAccounts } from "../src/lib/accounts";
import { dedupeKey, processPayload } from "../src/lib/engine";
import { resumeDueRuns } from "../src/lib/engine-run";
import { catchMissedComments } from "../src/lib/missed";
import { clearCredsCache, getCreds, listMedia } from "../src/lib/instagram";
import { saveConnection } from "../src/lib/connect";
import { libraryItem, publicItem, saveItem } from "../src/lib/library";
import { forgetPerson } from "../src/lib/forget";
import { twoStepOn, saveTwoStep } from "../src/lib/two-step";
import { senderReady } from "../src/lib/email";
import { readFileSync, readdirSync } from "node:fs";
import { risky } from "../kit/migrate.mjs";

// ---- 1. What really goes to Supabase, with the real client: every request says which account it is for.
{
  const sent: { url: URL; method: string; body: any }[] = [];
  let answer = "[]";
  globalThis.fetch = (async (u: any, i: any = {}) => {
    sent.push({ url: new URL(String(u)), method: i.method || "GET", body: i.body ? JSON.parse(i.body) : undefined });
    return new Response(answer, { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  let account: number | null = 2;
  const c = createClient("https://db.test", "key", { auth: { persistSession: false }, global: { fetch: scopedFetch(async () => account) } });
  const last = () => sent.at(-1)!;
  const asks = () => last().url.searchParams.getAll("account");

  await c.from("contacts").select("*").or("email.is.null,name.is.null");
  assert.deepEqual(asks(), ["eq.2"]);
  await c.from("contacts").select("id", { count: "exact", head: true });
  assert.deepEqual([last().method, asks()], ["HEAD", ["eq.2"]]);
  await c.from("runs").update({ status: "expired" }).lt("updated_at", "x");
  assert.deepEqual([last().method, asks()], ["PATCH", ["eq.2"]]);
  await c.from("events").delete().eq("type", "x");
  assert.deepEqual([last().method, asks()], ["DELETE", ["eq.2"]]);
  await c.from("events").select("id").eq("account", 1);
  assert.deepEqual(asks(), ["eq.1", "eq.2"], "asking for another account finds nothing: both have to be true");
  await c.from("events").insert({ type: "x", account: 1 }).select("id");
  assert.equal(last().body.account, 2, "can't be written to another account");
  await c.from("messages").insert([{ text: "a" }, { text: "b" }]);
  assert.deepEqual(last().body.map((r: any) => r.account), [2, 2]);
  assert.match(last().url.searchParams.get("columns")!, /"account"/);
  await c.from("settings").update({ global_pause: true }).eq("id", 1);
  assert.match(last().url.pathname, /\/account_settings$/);
  assert.equal(last().url.searchParams.get("id"), "eq.2");
  await c.rpc("stats_media", { days: 5 });
  assert.match(last().url.pathname, /\/rpc\/account_stats_media$/);
  assert.deepEqual(last().body, { days: 5, for_account: 2 });
  await c.from("webhook_events").select("id");
  assert.deepEqual(asks(), []);

  answer = JSON.stringify([{ igsid: "2~USER", username: "fan" }]);
  const { data } = await c.from("contacts").insert({ igsid: "USER" }).select("*");
  assert.equal(last().body.igsid, "2~USER");
  assert.equal(data![0].igsid, "USER", "the code never sees the mark");
  await c.from("contacts").select("*").eq("igsid", "USER");
  assert.equal(last().url.searchParams.get("igsid"), "eq.2~USER");
  answer = "[]";

  account = 1;
  await c.from("contacts").select("*").eq("igsid", "USER");
  assert.deepEqual([asks(), last().url.searchParams.get("igsid")], [["eq.1"], "eq.USER"], "the first account doesn't see the others either");
  await c.from("settings").select("*").eq("id", 1);
  assert.match(last().url.pathname, /\/settings$/);
  account = null;
  await c.from("contacts").select("*");
  assert.deepEqual(asks(), [], "before the database step: as it always was");
  assert.throws(() => scopeRequest("https://db.test/rest/v1/rpc/something", { method: "POST" }, 1), /doesn't know about accounts/);
  assert.throws(() => scopeRequest("https://db.test/rest/v1/settings", undefined, 2), /id 1/);
}

// ---- 2. Every table is either split or knowingly shared, and the database step only adds things.
{
  const sql = readdirSync("supabase/migrations").sort().map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
  const made = [...sql.matchAll(/create table if not exists (\w+)/g)].map((m) => m[1]);
  const split = [...sql.matchAll(/alter table (\w+)\s+add column if not exists account int not null default 1/g)].map((m) => m[1]);
  assert.deepEqual(made.filter((t) => !split.includes(t)).sort(), ["account_settings", "settings", "webhook_events"], "a new table needs a column `account`");
  assert.deepEqual(risky(readFileSync("supabase/migrations/002_accounts.sql", "utf8")), []);
}

// ---- 3. Two accounts, the same keyword, the same person.
process.env.APP_URL = "https://app.test";
let calls: { path: string; token: string; body: any }[] = [];
let assigned = [{ id: "BIZ", username: "business" }, { id: "ME", username: "personal" }];
let comments: any[] = [];
globalThis.fetch = (async (u: any, i: any = {}) => {
  const url = new URL(String(u)), path = url.pathname.replace(/^\/v[\d.]+/, "");
  calls.push({ path, token: String(i.headers?.Authorization || "").replace("Bearer ", ""), body: i.body ? JSON.parse(i.body) : undefined });
  if (path.endsWith("/messages")) return Response.json({ message_id: `m${calls.length}` });
  if (path.endsWith("/assigned_instagram_accounts")) return Response.json({ data: assigned });
  if (path.endsWith("/media")) return Response.json({ data: [{ id: `POST-OF-${path.split("/")[1]}` }] });
  if (path.endsWith("/comments")) return Response.json({ data: comments });
  return Response.json({ success: true });
}) as typeof fetch;
const steps = (text: string) => [{ type: "message", text, button_action: "none", button_label: "", link_url: "" }];
const auto = (id: string, account: number, text: string) => ({ id, account, name: id, active: true, trigger_type: "comment", keywords: ["guide"], match_mode: "contains", media_id: null, public_reply_enabled: false, public_replies: [], steps: steps(text), cooldown_hours: 24, updated_at: new Date(Date.now() - 3600_000).toISOString() });
const start = () => {
  for (const t of Object.keys(tables)) tables[t] = [];
  tables.settings = [{ id: 1, ig_user_id: "BIZ", ig_username: "business", access_token: "biz-token" }];
  tables.account_settings = [{ id: 2, ig_user_id: "ME", ig_username: "personal", access_token: "me-token" }];
  tables.automations = [auto("a1", 1, "from the business"), auto("a2", 2, "from me")];
  for (const t of ["contacts", "runs", "events", "messages", "webhook_events", "email_log"]) tables[t] = [];
  calls = []; comments = [];
  forgetAccounts(); clearCredsCache();
};
const comment = (to: string, id: string, from = "FAN") => ({ object: "instagram", entry: [{ id: to, changes: [{ field: "comments", value: { id, text: "Guide please", from: { id: from, username: "fan" }, media: { id: "SHARED" } } }] }] });
const dms = () => calls.filter((c) => c.path.endsWith("/messages")).map((c) => [c.path, c.token, c.body.message.text]);
const owners = (t: string) => [...new Set(tables[t].map((r) => r.account))].sort();

start();
assert.deepEqual((await accounts()).map((a) => a.id), [1, 2]);
await processPayload(comment("ME", "c1"));
assert.deepEqual(dms(), [["/ME/messages", "me-token", "from me"]], "only the account of the comment answers, with its own access");
for (const t of ["contacts", "runs", "events", "messages"]) assert.deepEqual(owners(t), [2], `${t} belong to that account`);

calls = [];
await processPayload(comment("BIZ", "c1")); // a post that both accounts share: the same comment comes in twice
assert.deepEqual(dms(), [["/BIZ/messages", "biz-token", "from the business"]]);
assert.notEqual(dedupeKey(comment("BIZ", "c1"), 1), dedupeKey(comment("ME", "c1"), 2));
assert.equal(tables.contacts.length, 2, "one person, known to both accounts apart");

// At the same moment: the work of one never slips into the other.
start();
await Promise.all(Array.from({ length: 40 }, (_, n) => processPayload(comment(n % 2 ? "ME" : "BIZ", `p${n}`, `FAN${n}`))));
assert.equal(dms().length, 40);
assert.ok(dms().every(([path, token, text]) => (path === "/ME/messages" ? token === "me-token" && text === "from me" : token === "biz-token" && text === "from the business")));
for (const e of tables.events.filter((x) => x.automation_id)) assert.equal(e.account, e.automation_id === "a1" ? 1 : 2);

// Unknown account: nothing is sent, and it is not given to somebody else.
start();
await assert.rejects(processPayload(comment("STRANGER", "c9")), /isn't in this app/);
assert.equal(dms().length, 0);
// With one account it is always that one, as before.
start(); tables.account_settings = []; forgetAccounts();
assert.equal(await accountOfInstagram("whatever"), 1);

// Pausing one account leaves the other working.
start(); tables.settings[0].global_pause = true;
await processPayload(comment("BIZ", "c2")); await processPayload(comment("ME", "c3"));
assert.deepEqual(dms().map((d) => d[0]), ["/ME/messages"]);

// The timer: waiting conversations and missed comments go out with their own account.
start();
const person = { id: "p2", account: 2, igsid: "FAN", username: "fan", last_inbound_at: new Date().toISOString(), custom: {} };
tables.contacts = [person];
tables.runs = [{ id: "r2", account: 2, automation_id: "a2", contact_id: "p2", status: "waiting", waiting_for: "retry", resume_at: new Date(Date.now() - 1000).toISOString(), step_index: 0, attempts: 1, data: { opened: true }, comment_id: null, started_at: new Date().toISOString(), updated_at: new Date().toISOString() }];
await withAccount(1, resumeDueRuns);
assert.equal(dms().length, 0, "account 1 doesn't touch the conversations of account 2");
await withAccount(2, resumeDueRuns);
assert.deepEqual(dms(), [["/ME/messages", "me-token", "from me"]]);
start();
comments = [{ id: "late", text: "guide", timestamp: new Date(Date.now() - 120_000).toISOString(), from: { id: "FAN", username: "fan" } }];
assert.equal(await withAccount(2, () => catchMissedComments()), 1);
assert.deepEqual(dms(), [["/ME/messages", "me-token", "from me"]]);
assert.equal(tables.webhook_events.at(-1)!.dedupe_key ?? "", "c:late@2");

// ---- 4. What is remembered, stored files, public links, deleting somebody.
start();
assert.equal((await withAccount(1, () => listMedia(5)))[0].id, "POST-OF-BIZ");
assert.equal((await withAccount(2, () => listMedia(5)))[0].id, "POST-OF-ME");
process.env.IG_ACCESS_TOKEN = "old-setting"; process.env.IG_USER_ID = "BIZ"; process.env.RESEND_API_KEY = "x"; process.env.EMAIL_FROM = "Business <hi@business.test>";
tables.account_settings[0].access_token = null; clearCredsCache();
await assert.rejects(withAccount(2, getCreds), /not connected/, "never falls back to the access of the first account");
assert.deepEqual([await withAccount(1, senderReady), await withAccount(2, senderReady)], [true, false], "nor sends emails from its address");
for (const k of ["IG_ACCESS_TOKEN", "IG_USER_ID", "RESEND_API_KEY", "EMAIL_FROM"]) delete process.env[k];

start();
const item = (title: string) => ({ title, kind: "link" as const, text: "hi", button_label: "Open", send_as: "button" as const, url: `https://${title}.test` });
const mine = await withAccount(2, () => saveItem(item("personal")));
const theirs = await withAccount(1, () => saveItem(item("business")));
assert.equal(await withAccount(1, () => libraryItem(mine.id)), null);
assert.equal(await withAccount(2, () => libraryItem(theirs.id)), null);
assert.equal((await publicItem(mine.id))?.title, "personal", "a public link works whatever account it is from");
assert.ok([...files.keys()].some((k) => k.startsWith("account-2/index/")) && [...files.keys()].some((k) => k.startsWith("index/")));
await assert.rejects(withAccount(2, () => saveItem({ ...item("x"), kind: "file", file: { path: "files/00000000-0000-0000-0000-000000000000/a.pdf", name: "a.pdf" } } as never)), /Choose the file again/);

await processPayload(comment("ME", "d1")); await processPayload(comment("BIZ", "d2"));
assert.equal(await accountOfRow("runs", "id", tables.runs.find((r) => r.account === 2)!.id), 2);
assert.equal(await withAccount(2, () => forgetPerson("FAN")), null);
assert.deepEqual(owners("contacts"), [1], "deleted in one account, still there in the other");

// Two-step login belongs to the app: choosing another account never turns it off.
await withAccount(2, () => saveTwoStep(true));
assert.equal(await withAccount(2, () => twoStepOn()), true);
assert.equal(await withAccount(1, () => twoStepOn()), true);

// ---- 5. Connecting.
start(); tables.account_settings = []; forgetAccounts();
const added = await saveConnection("new-token", true);
assert.equal(added.username, "personal", "picks the one that isn't in the app yet");
assert.deepEqual([tables.settings[0].access_token, tables.account_settings[0].access_token], ["biz-token", "new-token"], "the first account keeps its own access");
start(); assigned = [{ id: "ME", username: "personal" }];
await assert.rejects(withAccount(1, () => saveConnection("t", false)), /Switch to @personal first/);
assert.equal(tables.settings[0].access_token, "biz-token");
assert.equal((await withAccount(1, () => saveConnection("renewed", true))).account, 2, "adding it again renews its access");
assert.deepEqual([tables.account_settings.length, tables.account_settings[0].access_token], [1, "renewed"]);
assigned = [{ id: "THIRD", username: "third" }];
await assert.rejects(withAccount(1, () => saveConnection("t", false)), /use “Add account”/);
assert.equal(tables.settings[0].ig_user_id, "BIZ");

// ---- 6. Removing one: everything of it goes, nothing of the other, and it can't come back through the back door.
const { removeAccount, finishRemovals, accountSize } = await import("../src/lib/remove-account");
const fill = async () => {
  start(); files.clear(); assigned = [{ id: "BIZ", username: "business" }, { id: "ME", username: "personal" }];
  for (const [to, id] of [["BIZ", "r1"], ["ME", "r2"]]) {
    tables.webhook_events.push({ id: Number(id.slice(1)), payload: comment(to, id), processed_at: "x" });
    await processPayload(comment(to, id));
  }
  for (const n of [1, 2]) {
    await withAccount(n, () => saveItem(item(`of-${n}`)));
    const at = n === 1 ? "" : "account-2/";
    files.set(`${at}files/00000000-0000-0000-0000-00000000000${n}/a.pdf`, { body: "x", type: "application/pdf", size: 1 });
    for (const t of ["newsletters", "email_log"]) (tables[t] ||= []).push({ id: `${t}${n}`, account: n });
  }
  await saveTwoStep(true);
  calls = [];
};
const DATA = ["automations", "contacts", "runs", "events", "messages", "newsletters", "email_log"];
const picture = (n: number) => JSON.stringify([DATA.map((t) => tables[t].filter((r) => (r.account ?? 1) === n)), [...files.keys()].filter((k) => k.startsWith("account-2/") === (n === 2)), tables.webhook_events.filter((r) => r.payload.entry[0].id === (n === 1 ? "BIZ" : "ME"))]);
for (const [gone, stays, goneId, stayId, stayPath] of [[2, 1, "ME", "BIZ", "/BIZ/messages"], [1, 2, "BIZ", "ME", "/ME/messages"]] as const) {
  await fill();
  process.env.IG_USER_ID = "BIZ"; process.env.IG_ACCESS_TOKEN = "old-setting"; // from the time of one account: must not bring account 1 back
  assert.deepEqual(await accountSize(gone), { automations: 1, contacts: 1 });
  const before = picture(stays);
  assert.equal(await removeAccount(gone), true);
  assert.ok(calls.some((c) => c.path === `/${goneId}/subscribed_apps`), "Instagram is told to stop");
  assert.equal(picture(stays), before, "nothing of the other account changed");
  for (const t of DATA) assert.deepEqual(tables[t].filter((r) => (r.account ?? 1) === gone && r.type !== "two_step"), [], `${t} are gone`);
  assert.equal(await twoStepOn(), true, "two-step login stays on, also when the first account goes");
  assert.equal([...files.keys()].filter((k) => k.startsWith("account-2/") === (gone === 2)).length, 0);
  assert.equal(tables.webhook_events.filter((r) => r.payload.entry[0].id === goneId).length, 0);
  const row = (gone === 1 ? tables.settings : tables.account_settings)[0];
  assert.deepEqual([row.access_token, row.ig_user_id, row.ig_username], [null, null, null]);
  assert.deepEqual((await accounts(true)).map((a) => a.id), [stays]);

  // Instagram still sends something for it: not answered by the account that is left.
  calls = [];
  await assert.rejects(processPayload(comment(goneId, "late1")), /isn't in this app/);
  assert.equal(calls.length, 0);
  await processPayload(comment(stayId, "still1", "SOMEBODY"));
  assert.deepEqual(dms().map((d) => d[0]), [stayPath], "the other one just goes on");

  // Something slipped in at the last moment: the timer deletes it.
  tables.contacts.push({ id: "late", account: gone, igsid: "L" });
  const now = picture(stays);
  await finishRemovals();
  assert.equal(tables.contacts.some((c) => c.id === "late"), false);
  assert.equal(picture(stays), now);

  await assert.rejects(removeAccount(stays), /only account/);
  await assert.rejects(removeAccount(gone), /not in the app/);

  // And back again: a new, empty account.
  delete process.env.IG_USER_ID; delete process.env.IG_ACCESS_TOKEN;
  const back = await withAccount(stays, () => saveConnection("again", true));
  assert.ok(![1, 2].includes(back.account));
  assert.deepEqual(await accountSize(back.account), { automations: 0, contacts: 0 });
}
// More rows than fit in one request.
await fill();
for (let i = 0; i < 12_001; i++) tables.events.push({ id: 1e6 + i, account: 2, type: "comment_received", meta: {} });
assert.equal(await removeAccount(2), true);
assert.equal(tables.events.filter((e) => e.account === 2).length, 0);
// Cut off halfway: out of the app at once, and finished later.
await fill(); store.broken = true;
assert.equal(await removeAccount(2), false);
assert.deepEqual((await accounts(true)).map((a) => a.id), [1]);
store.broken = false;
await finishRemovals();
assert.equal([...files.keys()].filter((k) => k.startsWith("account-2/")).length, 0);

console.log("✅ accounts are strictly apart, and removing one leaves the other alone");
