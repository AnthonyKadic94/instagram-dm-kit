/* eslint-disable @typescript-eslint/no-explicit-any */
/* Nobody misses their DM: temporary errors, cut-off conversations and the waiting time (fake DB, mocked Instagram). */
import assert from "node:assert/strict";
import { tables } from "./fake-db";
import { processPayload } from "../src/lib/engine";
import { resumeDueRuns } from "../src/lib/engine-run";
import type { Step } from "../src/lib/types";

process.env.APP_URL = "https://app.test";
let answer: "ok" | "busy" | "offline" | "refused" | "unknown" = "ok";
let sent: any[] = [], tries = 0, publicReplies = 0;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = new URL(String(input));
  if (url.pathname.endsWith("/replies")) { publicReplies++; return Response.json({ id: "r" }); }
  if (!url.pathname.endsWith("/messages")) return Response.json({ id: "x", username: "fan", is_user_follow_business: true });
  tries++;
  const error = (code: number) => Response.json({ error: { message: "no", code } }, { status: 400 });
  const body = JSON.parse(init.body);
  if (answer === "busy") return error(4);
  if (answer === "refused") return error(551);
  if (answer === "unknown" && body.message.attachment) return error(1);
  if (answer === "offline") throw new TypeError("fetch failed");
  sent.push(body);
  return Response.json({ message_id: `m${tries}` });
}) as typeof fetch;

const steps: Step[] = [{ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "next" }, { type: "message", text: "Second", button_action: "none" }];
const reset = () => {
  answer = "ok"; sent = []; tries = 0; publicReplies = 0;
  for (const t of ["contacts", "runs", "events", "messages", "webhook_events"]) tables[t] = [];
  tables.settings = [{ id: 1, ig_user_id: "BIZ", ig_username: "mybiz", access_token: "tok", global_pause: false }];
  tables.automations = [{ id: "a", name: "A", active: true, trigger_type: "comment", keywords: ["agent"], match_mode: "contains", media_id: null, public_reply_enabled: true, public_replies: ["Check your DMs"], steps, cooldown_hours: 24 }];
};
const comment = (id: string) => processPayload({ object: "instagram", entry: [{ id: "BIZ", changes: [{ field: "comments", value: { id, text: "agent", from: { id: "U", username: "fan" }, media: { id: "M" } } }] }] } as any);
const tap = (run: any, action: string) => processPayload({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: "U" }, recipient: { id: "BIZ" }, postback: { mid: `p${Math.random()}`, title: action, payload: `RUN:${run.id}:${action}` } }] }] } as any);
const run = () => tables.runs.at(-1)!;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const due = () => { run().resume_at = ago(1); };

// a short problem: the same DM goes out later, once, without a second public reply
for (const problem of ["busy", "offline"] as const) {
  reset();
  answer = problem;
  await comment("c1");
  assert.equal(tries, 1, `${problem}: not hammered with other kinds of messages`);
  assert.deepEqual([run().status, run().waiting_for], ["waiting", "retry"]);
  answer = "ok";
  await resumeDueRuns();
  assert.equal(sent.length, 0, "not before its time");
  due();
  await resumeDueRuns(); await resumeDueRuns();
  assert.equal(sent.length, 1, problem);
  assert.deepEqual(sent[0].recipient, { comment_id: "c1" });
  assert.deepEqual([run().status, run().waiting_for, run().error, publicReplies], ["waiting", "open", null, 1]);
  await tap(run(), "OPEN");
  assert.equal(sent[1].message.text, "Second");
  assert.equal(run().status, "completed");
}

// it stays broken: a limited number of tries, then it is reported and they can comment again
reset();
answer = "busy";
await comment("c1");
for (let i = 0; i < 10; i++) { if (run().status === "waiting") due(); await resumeDueRuns(); }
assert.equal(tries, 6, "the first time and 5 more");
assert.equal(run().status, "failed");
assert.ok(tables.events.some((e) => e.type === "error"));
answer = "ok";
await comment("c2");
assert.equal(sent.length, 1, "whoever got nothing doesn't have to wait");
await comment("c3");
assert.equal(sent.length, 1, "whoever got the DM does");

// Instagram refuses for good: no more tries
reset();
answer = "refused";
await comment("c1");
assert.equal(run().status, "failed");
const before = tries;
await resumeDueRuns();
assert.equal(tries, before);

// "unknown error" on the button: plain text right away
reset();
answer = "unknown";
await comment("c1");
assert.match(sent[0].message.text, /reply "yes"/);
assert.equal(run().waiting_for, "open");

// Instagram's answer got lost, but the DM had arrived: a tap still works
reset();
await comment("c1");
Object.assign(run(), { status: "failed", waiting_for: null });
await tap(run(), "OPEN");
assert.equal(sent.at(-1).message.text, "Second");

// the app was cut off before the DM: finished a few minutes later, and the same event doesn't start a second one
reset();
tables.contacts = [{ id: "k", igsid: "U", username: "fan", tags: [], custom: {}, newsletter_status: "none", email: null }];
const cut = (minutes: number) => { tables.runs = [{ id: "r", automation_id: "a", contact_id: "k", comment_id: "c1", media_id: "M", status: "active", step_index: 0, attempts: 0, data: {}, started_at: ago(minutes), updated_at: ago(minutes) }]; };
cut(1);
tables.automations[0].cooldown_hours = 0; // the waiting time isn't what stops it
await comment("c1");
await resumeDueRuns();
assert.deepEqual([sent.length, tables.runs.length], [0, 1], "may still be busy");
cut(4);
await resumeDueRuns(); await resumeDueRuns();
assert.equal(sent.length, 1);
cut(60 * 25);
await resumeDueRuns();
assert.equal(sent.length, 1, "too old: no DM out of the blue");

// two comments at the same moment: one DM, one public reply, and it is counted once
for (let i = 0; i < 20; i++) {
  reset();
  await Promise.all([comment("c1"), comment("c2"), comment("c3")]);
  assert.deepEqual([sent.length, publicReplies], [1, 1]);
  assert.deepEqual([tables.runs.length, tables.webhook_events.length], [1, 0], "the lock is gone again");
  assert.equal(tables.events.filter((e) => e.type === "keyword_matched").length, 1);
}
reset();
tables.automations[0].cooldown_hours = 0;
await Promise.all([comment("c1"), comment("c2")]);
assert.equal(sent.length, 2, "without a waiting time every comment gets its DM");

// a lock left behind by a cut-off doesn't block someone for long
for (const [age, dms] of [[0, 0], [2, 1]]) {
  reset();
  tables.contacts = [{ id: "k", igsid: "U", username: "fan", tags: [], custom: {}, newsletter_status: "none", email: null }];
  tables.webhook_events = [{ id: 1, payload: {}, dedupe_key: "start:a:k", received_at: ago(age), processed_at: ago(age) }];
  await comment("c1");
  assert.equal(sent.length, dms);
}

console.log("✅ all retry assertions passed");
