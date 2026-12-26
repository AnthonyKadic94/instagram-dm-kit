/* eslint-disable @typescript-eslint/no-explicit-any */
/* Comments Instagram didn't tell us about, and how quickly an answer goes out (fake DB, mocked Instagram). */
import assert from "node:assert/strict";
import { tables } from "./fake-db";
import { dedupeKey, processPayload } from "../src/lib/engine";
import { forgetPerson } from "../src/lib/forget";
import { catchMissedComments } from "../src/lib/missed";
import type { Step } from "../src/lib/types";

process.env.APP_URL = "https://app.test";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
let onInstagram: Record<string, any[]> = {}, sent: any[] = [], order: string[] = [], asked: string[] = [];
let replyDone: Promise<void> = Promise.resolve();
globalThis.fetch = (async (input: any, init: any = {}) => {
  const path = new URL(String(input)).pathname.replace(/^\/v[\d.]+/, "");
  if (path.endsWith("/replies")) { await replyDone; order.push("public"); return Response.json({ id: "r" }); }
  if (path.endsWith("/messages")) { sent.push(JSON.parse(init.body)); order.push("dm"); return Response.json({ message_id: `m${sent.length}` }); }
  if (path === "/BIZ/media") return Response.json({ data: Object.keys(onInstagram).map((id) => ({ id })) });
  const reel = path.match(/^\/(\w+)\/comments$/)?.[1];
  if (reel) { asked.push(reel); return onInstagram[reel] ? Response.json({ data: onInstagram[reel] }) : Response.json({ error: { message: "gone", code: 100 } }, { status: 400 }); }
  order.push("profile");
  return Response.json({ id: "x", username: "fan", name: "Jamie Fan", is_user_follow_business: true });
}) as typeof fetch;

const steps: Step[] = [{ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "next" }, { type: "message", text: "For {first_name}", button_action: "none" }];
const auto = (o: object = {}) => ({ id: "a", name: "A", active: true, trigger_type: "comment", keywords: ["agent"], match_mode: "contains", media_id: "M", public_reply_enabled: true, public_replies: ["Check your DMs"], steps, cooldown_hours: 24, updated_at: ago(60), ...o });
const reset = (...autos: any[]) => {
  sent = []; order = []; asked = []; onInstagram = {}; replyDone = Promise.resolve();
  for (const t of ["contacts", "runs", "events", "messages", "webhook_events"]) tables[t] = [];
  tables.settings = [{ id: 1, ig_user_id: "BIZ", ig_username: "mybiz", access_token: "tok", global_pause: false }];
  tables.automations = autos.length ? autos : [auto()];
};
const said = (id: string, minutes: number, from = `U-${id}`, text = "Agent!") => ({ id, text, timestamp: ago(minutes).replace(/\.\d+Z$/, "+0000"), from: { id: from, username: from } });
const event = (c: any, media = "M") => ({ object: "instagram", entry: [{ id: "BIZ", changes: [{ field: "comments", value: { id: c.id, text: c.text, from: c.from, media: { id: media } } }] }] });
const cameIn = (c: any) => { tables.webhook_events.push({ id: 1000 + tables.webhook_events.length, payload: event(c), dedupe_key: dedupeKey(event(c) as any), attempts: 1, received_at: ago(1), processed_at: ago(1) }); return processPayload(event(c) as any); };
const answered = () => sent.map((s) => s.recipient.comment_id).sort();

// one that was skipped gets its DM and public reply, once
reset();
onInstagram.M = [said("new", 5), said("known", 10)];
await cameIn(onInstagram.M[1]);
assert.equal(await catchMissedComments(), 1);
assert.deepEqual(answered(), ["known", "new"]);
assert.equal(await catchMissedComments(), 0);
assert.equal(sent.length, 2, "never twice");
assert.ok(tables.webhook_events.every((e) => e.processed_at));

// two checks at the same moment still send one DM
reset();
onInstagram.M = [said("new", 5)];
await Promise.all([catchMissedComments(), catchMissedComments()]);
assert.equal(sent.length, 1);

// left alone: from before it went live, too fresh, our own, without the keyword, older than a day
reset();
onInstagram.M = [said("before", 61), said("fresh", 0.2), said("own", 5, "BIZ"), said("other", 5, "V", "nice")];
await catchMissedComments();
assert.equal(sent.length, 0);
reset(auto({ updated_at: ago(60 * 48) }));
onInstagram.M = [said("old", 60 * 25), said("today", 60 * 23)];
await catchMissedComments();
assert.deepEqual(answered(), ["today"]);

// off, paused, or without a date: nothing goes out
for (const off of [{ active: false }, { updated_at: null }, { media_id: "none" }]) { reset(auto(off)); onInstagram.M = [said("c", 5)]; await catchMissedComments(); assert.equal(sent.length, 0); }
reset();
tables.settings[0].global_pause = true;
onInstagram.M = [said("c", 5)];
await catchMissedComments();
tables.settings[0].global_pause = false;
await catchMissedComments();
assert.equal(sent.length, 0, "a comment during a pause gets nothing afterwards either");

// someone whose data was deleted isn't written to again
reset();
onInstagram.M = [said("c", 5)];
await cameIn(onInstagram.M[0]);
assert.equal(await forgetPerson("U-c"), null);
assert.equal(tables.webhook_events.length, 0);
assert.equal(await catchMissedComments(), 0);
assert.deepEqual([sent.length, tables.contacts.length], [1, 0]);

// a deleted reel doesn't stop the others; an automation on every post looks at the newest ones; many reels take turns
reset(auto({ media_id: "Gone,M" }));
onInstagram.M = [said("c", 5)];
assert.equal(await catchMissedComments(), 1);
reset(auto({ media_id: null }));
onInstagram.P1 = [said("c", 5)];
assert.equal(await catchMissedComments(), 1);
reset(auto({ media_id: Array.from({ length: 25 }, (_, i) => `R${i}`).join() }));
for (let i = 0; i < 5; i++) { const before = asked.length; await catchMissedComments(Date.now() + i * 60_000); assert.equal(asked.length - before, 10); }
assert.equal(new Set(asked).size, 25);

// fast: the DM doesn't wait for the public reply
reset();
let release = () => {};
replyDone = new Promise((r) => { release = r; });
const busy = processPayload(event(said("c", 0)) as any);
await new Promise((r) => setTimeout(r, 50));
assert.deepEqual(order, ["dm"]);
release();
await busy;
assert.deepEqual(order, ["dm", "public"]);

// fast: a tap is answered before the profile is refreshed, but a name that isn't known yet comes first
const tap = () => processPayload({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: "U-c" }, recipient: { id: "BIZ" }, postback: { mid: "p", title: "Go", payload: `RUN:${tables.runs[0].id}:OPEN` } }] }] } as any);
for (const [name, expected] of [["Jamie", ["dm", "profile"]], [null, ["profile", "dm"]]] as const) {
  reset();
  await processPayload(event(said("c", 0)) as any);
  Object.assign(tables.contacts[0], { name, custom: {} });
  order = [];
  await tap();
  assert.deepEqual(order, expected);
  assert.equal(sent.at(-1).message.text, "For Jamie");
}

console.log("✅ all missed-comment assertions passed");
