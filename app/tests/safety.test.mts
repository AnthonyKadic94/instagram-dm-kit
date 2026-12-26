/* eslint-disable @typescript-eslint/no-explicit-any */
/* The rules that keep strangers out and personal data safe. */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tables, db } from "./fake-db";
import { processPayload } from "../src/lib/engine";
import { resumeDueRuns } from "../src/lib/engine-run";
import { forgetPerson } from "../src/lib/forget";
import { applyFilter, cleanFilter } from "../src/lib/contacts";
import { verifySignature } from "../src/lib/instagram";
import { parseSignedRequest } from "../src/lib/meta-signed-request";

process.env.IG_APP_SECRET = "shh";
process.env.APP_URL = "https://app.test";

// messages from Meta: only with the right signature
const sign = (body: string, secret = "shh") => `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
assert.equal(await verifySignature("{}", sign("{}")), true);
for (const bad of [null, "", "sha256=", sign("{}", "other"), sign("{} "), sign("{}").slice(0, -1)]) assert.equal(await verifySignature("{}", bad), false, String(bad));
const b64 = (v: crypto.BinaryLike) => Buffer.from(v as any).toString("base64url");
const request = (secret: string) => { const p = b64(JSON.stringify({ user_id: "U" })); return `${b64(crypto.createHmac("sha256", secret).update(p).digest())}.${p}`; };
assert.equal(parseSignedRequest(request("shh"))?.user_id, "U");
for (const bad of [request("other"), "", "a.b", request("shh").replace(/\..*/, `.${b64('{"user_id":"V"}')}`)]) assert.equal(parseSignedRequest(bad), null);

// every dashboard page and every action asks for the owner's login itself
const root = fileURLToPath(new URL("../src/app/", import.meta.url));
const files = (readdirSync(root, { recursive: true }) as string[]).map(String);
const pages = files.filter((f) => f.startsWith("(dashboard)") && f.endsWith("page.tsx"));
assert.ok(pages.length >= 12);
for (const f of pages) assert.match(readFileSync(join(root, f), "utf8"), /export default async function[\s\S]*\brequireOwner\(\)/, `${f} has no requireOwner()`);
const actions = readFileSync(join(root, "(dashboard)/actions.ts"), "utf8").split(/^export async function /m).slice(1);
assert.ok(actions.length > 10);
for (const a of actions) if (!a.startsWith("logout")) assert.match(a, /\brequireOwner\(\)/, `${a.split("(")[0]} has no requireOwner()`);
for (const a of readFileSync(join(root, "(dashboard)/settings/two-step-actions.ts"), "utf8").split(/^export async function /m).slice(1)) assert.match(a, /\brequireOwner\(\)/, `${a.split("(")[0]} has no requireOwner()`);
// API addresses are open unless they check: a new one has to be put on this list on purpose
const OPEN = ["webhook", "cron", "meta/data-deletion", "meta/deauthorize", "newsletter/confirm", "newsletter/unsubscribe"];
for (const f of files.filter((f) => f.startsWith("api/") && f.endsWith("route.ts"))) {
  const name = f.slice(4, -9);
  if (!OPEN.includes(name)) assert.match(readFileSync(join(root, f), "utf8"), /getOwnerEmail\(\)|requireOwner\(\)|isOwnerEmail\(/, `${name} doesn't check the login`);
}

// buttons: only the person they were sent to, only the step they belong to, only within 24 hours
let sent: any[] = [];
globalThis.fetch = (async (input: any, init: any = {}) => {
  if (String(input).endsWith("/messages")) sent.push(JSON.parse(init.body));
  return Response.json({ message_id: "m", id: "x", username: "fan", is_user_follow_business: true });
}) as typeof fetch;
const say = (from: string, m: object) => processPayload({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: from }, recipient: { id: "BIZ" }, ...m }] }] } as any);
const tap = (from: string, action: string) => say(from, { postback: { mid: `p${Math.random()}`, title: "x", payload: `RUN:r:${action}` } });
const person = (id: string) => ({ id: `k${id}`, igsid: id, username: id.toLowerCase(), tags: [], custom: {}, newsletter_status: "none", email: null });
const message = (text: string) => ({ type: "message", text, button_action: "next", link_label: "Next" });
const start = (over: object = {}) => {
  sent = [];
  tables.settings = [{ id: 1, ig_user_id: "BIZ", ig_username: "mybiz", access_token: "tok", global_pause: false }];
  tables.automations = [{ id: "a", active: true, trigger_type: "dm_keyword", keywords: ["go"], match_mode: "contains", cooldown_hours: 0, steps: [message("one"), message("two"), message("three")] }];
  tables.contacts = [person("U"), person("V")];
  tables.events = []; tables.messages = [];
  tables.runs = [{ id: "r", automation_id: "a", contact_id: "kU", status: "waiting", waiting_for: "next", step_index: 0, attempts: 0, data: {}, updated_at: new Date().toISOString(), started_at: new Date().toISOString(), ...over }];
};
start(); await tap("V", "NEXT"); assert.equal(sent.length, 0, "someone else's button");
start(); await tap("U", "NL_YES"); assert.equal(tables.contacts[0].newsletter_status, "none", "a button of another step");
start({ status: "completed" }); await tap("U", "NEXT"); assert.equal(sent.length, 0, "an old button");
start(); await Promise.all([tap("U", "NEXT"), tap("U", "NEXT")]); assert.equal(sent.length, 1, "two taps at the same moment");
start(); await say("BIZ", { message: { mid: "own", text: "go" } }); assert.equal(sent.length, 0, "our own message starts nothing");
start(); await say("V", { message: { mid: "echo", text: "go", is_echo: true } }); assert.equal(sent.length, 0, "an echo starts nothing");
const hours = (n: number) => new Date(Date.now() - n * 3600_000).toISOString();
start({ updated_at: hours(25) }); await resumeDueRuns(); assert.equal(tables.runs[0].status, "expired");
start({ updated_at: hours(23) }); await resumeDueRuns(); assert.equal(tables.runs[0].status, "waiting");

// "delete all my data" also covers what Instagram sent in and older counted comments; others keep theirs
start();
const event = (from: string) => ({ payload: { entry: [{ changes: [{ value: { id: `c${from}`, from: { id: from, username: from.toLowerCase() } } }] }] } });
const chat = (from: string, to: string) => ({ payload: { entry: [{ messaging: [{ sender: { id: from }, recipient: { id: to } }] }] } });
const counted = (from: string) => ({ id: `e${from}`, type: "comment_received", meta: { comment_id: `c${from}`, username: from.toLowerCase(), text: "hi" } });
tables.webhook_events = [event("U"), chat("U", "BIZ"), chat("BIZ", "U"), event("V"), chat("V", "BIZ")];
tables.events = [counted("U"), counted("V")];
assert.equal(await forgetPerson("U"), null);
assert.deepEqual(tables.contacts.map((c) => c.igsid), ["V"]);
assert.deepEqual(tables.webhook_events, [event("V"), chat("V", "BIZ")]);
assert.deepEqual(tables.events.map((e) => e.meta), [{ comment_id: "cU" }, counted("V").meta], "still counted, without name and text");
await processPayload({ entry: [{ id: "BIZ", changes: [{ field: "comments", value: { id: "c9", text: "secret", from: { id: "W", username: "w" } } }] }] } as any);
assert.deepEqual(tables.events.at(-1)!.meta, { comment_id: "c9" }, "new comments are counted without name and text");

// the contact filters, used by the page and the download
tables.contacts = [{ ...person("A"), email: "a@x.y", newsletter_status: "subscribed" }, { ...person("B"), newsletter_status: "subscribed" }, { ...person("C"), email: "c@x.y", is_follower: true }, person("D")];
const found = async (f: string) => ((await applyFilter(db().from("contacts").select("*"), cleanFilter(f))) as any).data.map((c: any) => c.igsid).join("");
assert.deepEqual(await Promise.all(["all", "email", "subscribed", "noconsent", "followers", "nonsense"].map(found)), ["ABCD", "AC", "A", "C", "C", "ABCD"]);

// links in older emails: opening one only asks (email programs open links too), the button does it
const { GET: askOut, POST: out } = await import("../src/app/api/newsletter/unsubscribe/route");
const { GET: askIn, POST: into } = await import("../src/app/api/newsletter/confirm/route");
const t = "11111111-2222-3333-4444-555555555555";
const link = (token = t) => new Request(`https://app.test/x?t=${token}`);
tables.contacts = [{ ...person("U"), unsubscribe_token: t, newsletter_status: "pending" }];
const status = () => tables.contacts[0].newsletter_status;
assert.match(await (await askIn(link())).text(), /<form method="post"/);
assert.equal(status(), "pending");
await into(link()); assert.equal(status(), "subscribed");
await askOut(link()); assert.equal(status(), "subscribed");
await out(link()); assert.equal(status(), "unsubscribed");
for (const f of [askIn, into, askOut, out]) assert.equal((await f(link("<b>"))).status, 400);
assert.equal((await out(link(t.replace(/1/g, "9")))).status, 400);

console.log("✅ all safety assertions passed");
