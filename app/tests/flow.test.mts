/* eslint-disable @typescript-eslint/no-explicit-any */
/* End-to-end simulation of the comment → follow → email → deliver → newsletter flow with a fake DB and a mocked Instagram API. */
import assert from "node:assert/strict";
import { tables } from "./fake-db";
import { dedupeKey, processPayload } from "../src/lib/engine";
import { automationPatch, automationSchema, defaultSteps, directSteps, flowProblems, mediaIds, missingPermission, needsReel, NO_REEL, draftStep, firstDm, type Step } from "../src/lib/types";
import { matchesKeyword } from "../src/lib/keywords";
import { cleanWait, savedWait, saveWait, waitHours } from "../src/lib/wait";
import { db } from "./fake-db";
import { instagramLink, sharedItems, textParts } from "../src/lib/shared";

process.env.APP_URL = "https://app.test";
// How automations were saved before: email first, the newsletter question last. They must keep working.
const olderSteps: Step[] = [
  ...defaultSteps().slice(0, 2),
  { type: "ask_email", text: "What's your best email?", invalid_text: "That doesn't look like a valid email.", confirm_text: "Got it, thanks! 🙌", allow_skip: false, skip_label: "Skip" },
  { type: "deliver", text: "Here you go 👇 I've also sent it to {email}.", button_label: "Open it", send_email: true },
  { type: "newsletter_optin", text: "Want my newsletter?", yes_label: "Yes please", no_label: "No thanks", yes_reply: "Amazing! Check your inbox 📬", no_reply: "No worries!" },
];
let follows: boolean | undefined = false;
let rejectTemplates = false;
const hosts = new Set<string>();
const calls: { method: string; path: string; body: any }[] = [];
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = new URL(String(input));
  hosts.add(url.host);
  const body = init.body ? JSON.parse(init.body) : undefined;
  calls.push({ method: init.method || "GET", path: url.pathname.replace(/^\/v[\d.]+/, ""), body });
  if (rejectTemplates && body?.message?.attachment) return new Response(JSON.stringify({ error: { message: "template rejected", code: 100 } }), { status: 400 });
  if (url.pathname.endsWith("/messages")) return new Response(JSON.stringify({ message_id: `mid${calls.length}` }));
  if (url.pathname.endsWith("/replies")) return new Response(JSON.stringify({ id: "r1" }));
  if (url.pathname.endsWith("/USER1")) return new Response(JSON.stringify({ id: "USER1", username: "fan", name: "Jamie Fan", is_user_follow_business: follows }));
  return new Response(JSON.stringify({ error: { message: "unexpected " + url.pathname } }), { status: 400 });
}) as typeof fetch;

tables.settings = [{ id: 1, ig_user_id: "BIZ", ig_username: "mybiz", access_token: "tok", global_pause: false, default_reply: "Old reply from before 1.38" }];
tables.automations = [{
  id: "a1", name: "Agent reel", active: true, trigger_type: "comment", keywords: ["agent", "workflow"], match_mode: "contains",
  media_id: "M1", public_reply_enabled: true, public_replies: ["Check your DMs!"], steps: olderSteps,
  resource_title: "the Agent Skill", resource_url: "https://drive.google.com/x", email_subject: "s", email_body: "b", cooldown_hours: 24,
}];

const comment = (id: string, text: string, from = "USER1", media = "M1") => ({ object: "instagram", entry: [{ id: "BIZ", changes: [{ field: "comments", value: { id, text, from: { id: from, username: "fan" }, media: { id: media } } }] }] });
const dm = (m: any) => ({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: "USER1" }, recipient: { id: "BIZ" }, ...m }] }] });
const postbackFor = (action: string) => {
  const run = tables.runs.at(-1)!;
  return dm({ postback: { mid: `pb-${action}-${Math.random()}`, title: action, payload: `RUN:${run.id}:${action}` } });
};
const last = () => calls.filter((c) => c.method === "POST").at(-1)!; // reading a profile is not an answer
const sends = () => calls.filter((c) => c.path.endsWith("/messages"));

// keywords
assert.ok(matchesKeyword("AGENT!!! 🔥", ["agent"]));
assert.ok(matchesKeyword("send me the workflow please", ["workflow"]));
assert.ok(!matchesKeyword("agents", ["agent"]), "whole word only");
assert.ok(!matchesKeyword("reagent", ["agent"]));

// 1. non-matching comment and comment on another post: nothing sent
await processPayload(comment("c0", "nice video"));
await processPayload(comment("c0b", "agent", "USER1", "OTHER"));
assert.equal(calls.length, 0);

// 2. own comment ignored
await processPayload(comment("c0c", "agent", "BIZ"));
assert.equal(calls.length, 0);

// 3. matching comment → public reply + private reply with button
await processPayload(comment("c1", "Agent please!"));
assert.equal(calls[0].path, "/c1/replies");
assert.deepEqual(calls[1].body.recipient, { comment_id: "c1" });
assert.equal(calls[1].body.message.attachment.payload.buttons[0].type, "postback");
assert.match(calls[1].body.message.attachment.payload.text, /Hey fan/);
let run = tables.runs.at(-1)!;
assert.equal(run.status, "waiting"); assert.equal(run.waiting_for, "open");

// 4. same person comments again within cooldown → ignored
const before = calls.length;
await processPayload(comment("c2", "agent"));
assert.equal(calls.length, before);

// 5. taps button → profile fetched, not following → follow gate with profile link + recheck
await processPayload(postbackFor("OPEN"));
const gate = last();
assert.deepEqual(gate.body.recipient, { id: "USER1" });
const btns = gate.body.message.attachment.payload.buttons;
assert.equal(btns[0].url, "https://www.instagram.com/mybiz");
assert.match(btns[1].payload, /:FOLLOWED$/);
assert.equal(tables.runs.at(-1)!.waiting_for, "follow");

// 6. taps "I'm following" without following → still-not-following message
await processPayload(postbackFor("FOLLOWED"));
assert.match(last().body.message.attachment.payload.text, /can't see your follow/);

// 6b. nobody gets through without following: not after many taps, not by chatting, not when Instagram doesn't answer
for (let i = 0; i < 5; i++) await processPayload(postbackFor("FOLLOWED"));
follows = undefined;
await processPayload(postbackFor("FOLLOWED"));
follows = false;
assert.match(last().body.message.attachment.payload.text, /can't see your follow/);
const asked = sends().length;
await processPayload(dm({ message: { mid: "m0", text: "where is it?" } }));
assert.equal(sends().length, asked, "someone who chats isn't asked again and again");
assert.deepEqual([tables.runs.at(-1)!.waiting_for, tables.runs.at(-1)!.step_index, tables.runs.at(-1)!.status], ["follow", 1, "waiting"]);
// days later the button still works, and still checks
tables.runs.at(-1)!.status = "expired";
await processPayload(postbackFor("FOLLOWED"));
assert.equal(tables.runs.at(-1)!.status, "waiting");
tables.runs.at(-1)!.status = "expired";

// 7. follows, taps again → asks for email
follows = true;
await processPayload(postbackFor("FOLLOWED"));
assert.match(last().body.message.text, /best email/);
assert.equal(tables.runs.at(-1)!.waiting_for, "email");
assert.equal(tables.contacts[0].is_follower, true);

// 8. invalid email → re-ask
await processPayload(dm({ message: { mid: "m1", text: "my email is jamie at gmail" } }));
assert.match(last().body.message.text, /valid email/);

// 9. valid email → confirm, deliver (tracked link), newsletter question
const n = sends().length;
await processPayload(dm({ message: { mid: "m2", text: "Sure: Jamie@Example.com" } }));
const newSends = sends().slice(n);
assert.equal(tables.contacts[0].email, "jamie@example.com");
assert.match(newSends[0].body.message.text, /Got it/);
const deliver = newSends[1].body.message.attachment.payload;
assert.equal(deliver.buttons[0].url, `https://app.test/r/${tables.runs.at(-1)!.id}`);
assert.match(deliver.text, /jamie@example.com/);
assert.deepEqual(newSends[2].body.message.attachment.payload.buttons.map((b: any) => b.title), ["Yes please", "No thanks"]);
assert.equal(tables.runs.at(-1)!.waiting_for, "newsletter");

// 10. duplicate webhook delivery of the same button tap does nothing (stale)
const c2 = calls.length;
await processPayload(postbackFor("FOLLOWED"));
assert.equal(calls.length, c2);

// 11. yes to emails (typed) → permission + wording stored, run completed
await processPayload(dm({ message: { mid: "m3", text: "yes!" } }));
assert.equal(tables.contacts[0].newsletter_status, "subscribed");
assert.ok(tables.contacts[0].newsletter_consent_at);
assert.equal(tables.runs.at(-1)!.status, "completed");
assert.match(last().body.message.text, /Check your inbox/);

// events funnel
const types = tables.events.map((e) => e.type);
for (const t of ["comment_received", "keyword_matched", "public_reply_sent", "dm_sent", "opened", "follow_gate_shown", "follow_confirmed", "email_collected", "resource_delivered", "newsletter_optin", "run_completed"]) assert.ok(types.includes(t), `missing event ${t}`);
assert.ok(!types.includes("error"), "unexpected error event: " + JSON.stringify(tables.events.filter((e) => e.type === "error")));

// 12. DM keyword trigger skips the opening button, and an already-known email isn't asked again
tables.automations.push({ ...tables.automations[0], id: "a2", trigger_type: "dm_keyword", keywords: ["guide"], media_id: null });
const n2 = sends().length;
await processPayload(dm({ message: { mid: "m4", text: "guide" } }));
const s2 = sends().slice(n2);
assert.equal(s2.length, 1, "follow ok + email known + already pending → only the deliver message");
assert.ok(s2[0].body.message.attachment.payload.buttons[0].url.startsWith("https://app.test/r/"));
assert.equal(tables.runs.at(-1)!.status, "completed");

// 13. Unified Login payload: the comment id arrives as `comment_id`
const n3 = calls.length;
await processPayload({ object: "instagram", entry: [{ id: "BIZ", changes: [{ field: "comments", value: { comment_id: "c9", text: "agent", from: { id: "USER2", username: "fan2" }, media: { id: "AD1", original_media_id: "M1" } } }] }] });
assert.equal(calls[n3].path, "/c9/replies");
assert.deepEqual(calls[n3 + 1].body.recipient, { comment_id: "c9" });
assert.equal(dedupeKey({ entry: [{ id: "BIZ", changes: [{ field: "comments", value: { comment_id: "c9" } }] }] }), "c:c9");
assert.ok(hosts.size === 1 && hosts.has("graph.facebook.com"), "Unified Login only works on graph.facebook.com");

// 14. direct flow: one private reply whose button opens the link; nothing else is sent and the run is done
const base = tables.automations[0];
tables.automations = [{ ...base, id: "a3", media_id: "M3", steps: directSteps(), resource_url: "https://maps.example/x" }];
let k = sends().length;
await processPayload(comment("c14", "agent", "USER3", "M3"));
let sent = sends().slice(k);
assert.equal(sent.length, 1);
assert.deepEqual(sent[0].body.recipient, { comment_id: "c14" });
run = tables.runs.at(-1)!;
assert.deepEqual(sent[0].body.message.attachment.payload.buttons[0], { type: "web_url", title: "Open it", url: `https://app.test/r/${run.id}?s=0` });
assert.equal(run.status, "completed");

// 15. the click redirects to the link; first click counts as opened, robots don't count
const { GET } = await import("../src/app/r/[id]/route");
const click = (ua: string) => GET(new Request(`https://app.test/r/${run.id}?s=0`, { headers: { "user-agent": ua } }), { params: Promise.resolve({ id: run.id }) } as any);
const count = (t: string) => tables.events.filter((e) => e.type === t && e.run_id === run.id).length;
await click("facebookexternalhit/1.1");
assert.equal(count("link_clicked"), 0);
assert.equal((await click("iPhone")).headers.get("location"), "https://maps.example/x");
await click("iPhone");
assert.equal(count("link_clicked"), 2); assert.equal(count("opened"), 1);

// 16. Instagram refuses the button in a private reply → plain text that still contains the whole link, within 1000 bytes
rejectTemplates = true;
tables.automations[0].steps = [{ ...directSteps()[0], text: "🏔️ long text ".repeat(100) }];
await processPayload(comment("c16", "agent", "USER4", "M3"));
rejectTemplates = false;
run = tables.runs.at(-1)!;
assert.ok(last().body.message.text.endsWith(`Open it: https://app.test/r/${run.id}?s=0`));
assert.ok(Buffer.byteLength(last().body.message.text) <= 1000);
assert.equal(run.status, "completed");

// 17. message buttons: "next" waits for the tap, "link" opens its own link and the flow goes on
tables.automations[0].steps = [
  { type: "opening_dm", text: "hi", button_label: "Go", button_action: "next" },
  { type: "message", text: "one", button_action: "next", link_label: "More" },
  { type: "message", text: "two", button_action: "link", link_label: "Site", link_url: "https://own.example" },
  { type: "message", text: "three", button_action: "none" },
];
tables.contacts.find((c) => c.igsid === "USER1")!.custom = {};
await processPayload(comment("c17", "agent", "USER1", "M3"));
await processPayload(postbackFor("OPEN"));
assert.equal(last().body.message.attachment.payload.buttons[0].title, "More");
assert.equal(tables.runs.at(-1)!.waiting_for, "next");
k = sends().length;
const tap = postbackFor("NEXT");
await processPayload(tap); await processPayload(tap); // a double tap sends once
sent = sends().slice(k);
assert.equal(sent.length, 2);
assert.ok(sent[0].body.message.attachment.payload.buttons[0].url.endsWith("?s=2"));
assert.equal(sent[1].body.message.text, "three");
assert.equal(tables.runs.at(-1)!.status, "completed");

// 18. DM keyword + direct flow: the link message must not be skipped
tables.automations = [{ ...base, id: "a4", trigger_type: "dm_keyword", keywords: ["pins"], media_id: null, steps: directSteps() }];
k = sends().length;
await processPayload(dm({ message: { mid: "m18", text: "pins" } }));
assert.equal(sends().length, k + 1);
assert.equal(last().body.message.attachment.payload.buttons[0].type, "web_url");
assert.equal(tables.runs.at(-1)!.status, "completed");

// 18b. opening DM without a button: plain private reply, the next step follows once they answer
tables.automations = [{ ...base, id: "a5", media_id: "M5", public_reply_enabled: false, steps: [{ type: "opening_dm", text: "Where are you going?", button_label: "", button_action: "none" }, { type: "message", text: "Nice!" }] }];
k = sends().length;
await processPayload(comment("c18", "agent", "USER1", "M5"));
assert.equal(sends().length, k + 1);
assert.deepEqual(last().body, { recipient: { comment_id: "c18" }, message: { text: "Where are you going?" } });
assert.equal(tables.runs.at(-1)!.status, "waiting");
await processPayload(dm({ message: { mid: "m18b", text: "Italy" } }));
assert.equal(last().body.message.text, "Nice!");
assert.equal(tables.runs.at(-1)!.status, "completed");

// 18c. one automation on several posts: runs on each of them, not on others, and beats "any post"
tables.automations = [
  { ...base, id: "a6", media_id: null, public_reply_enabled: false, steps: directSteps() },
  { ...base, id: "a7", media_id: "M6,M7", public_reply_enabled: false, cooldown_hours: 0, steps: directSteps() },
];
for (const [cid, post, expected] of [["c19", "M6", "a7"], ["c20", "M7", "a7"], ["c21", "M", "a6"]]) {
  await processPayload(comment(cid, "agent", `P-${cid}`, post));
  assert.equal(tables.runs.at(-1)!.comment_id, cid);
  assert.equal(tables.runs.at(-1)!.automation_id, expected);
  assert.equal(tables.runs.at(-1)!.media_id, post);
}

// 19. problems are reported before going live
const flow = (steps: any[], resource_url: string | null = "https://x.y") => flowProblems({ trigger_type: "comment", steps, resource_url }).length;
const direct = directSteps()[0];
assert.equal(flow([direct]), 0);
assert.equal(flow(defaultSteps()), 0);
assert.equal(flow([direct], null), 1, "link missing");
assert.equal(flow([direct, { type: "message", text: "x" }]), 0, "sent once they reply");
assert.equal(flow([{ ...direct, text: "x".repeat(641) }]), 1, "too long");
assert.equal(flow([{ ...direct, button_action: "next" }]), 1, "nothing after next");
assert.equal(flow([{ ...direct, button_action: "none", button_label: "", text: "x".repeat(900) }], null), 0, "without a button longer text is fine");

// 19a. a draft without a reel: can't go live, and answers nobody even if it were on
{
  const draft = { trigger_type: "comment", media_id: NO_REEL };
  assert.ok(needsReel(draft));
  assert.deepEqual(mediaIds(draft), []);
  assert.deepEqual(flowProblems({ ...draft, steps: directSteps(), resource_url: "https://x.y" }), [{ step: null, message: "Select one reel first." }]);
  assert.ok(!needsReel({ trigger_type: "comment", media_id: null }), "any post is a choice");
  assert.ok(!needsReel({ trigger_type: "comment", media_id: "M1" }));
  assert.ok(!needsReel({ trigger_type: "dm_keyword", media_id: NO_REEL }), "messages have no reel");
  const before = tables.automations;
  tables.automations = [{ ...base, id: "draft", ...draft, steps: directSteps() }];
  const runs = tables.runs.length, sent = sends().length;
  await processPayload(comment("c-draft", "agent", "P-draft", "M-new"));
  assert.equal(tables.runs.length, runs);
  assert.equal(sends().length, sent);
  tables.automations = before;
}

// 19a2. they leave their email, but the link only goes out in the DM: no email is sent
{
  const before = { automations: tables.automations, from: tables.settings[0].email_from };
  process.env.RESEND_API_KEY = "test";
  tables.settings[0].email_from = "Me <me@test.example>";
  const mailed = () => [...hosts].some((h) => h.includes("resend"));
  hosts.clear();
  for (const send_email of [false, true]) {
    const post = `ME-${send_email}`;
    const steps = [{ ...directSteps()[0], button_action: "next" as const }, { type: "deliver" as const, text: "Here", button_label: "Open it", send_email }];
    assert.deepEqual(flowProblems({ trigger_type: "comment", media_id: post, steps, resource_url: "https://x.y" }), []);
    tables.automations = [{ ...base, id: post, media_id: post, public_reply_enabled: false, cooldown_hours: 0, steps, resource_url: "https://x.y" }];
    await processPayload(comment(`c-${post}`, "agent", "USER1", post));
    const c = tables.contacts.find((x: any) => x.igsid === "USER1")!;
    const email = c.email;
    c.email = "fan@test.example";
    await processPayload(postbackFor("OPEN"));
    c.email = email;
    assert.ok(last() && sends().at(-1)!.body.message.attachment, "the link always arrives in the DM");
    assert.equal(tables.runs.at(-1)!.status, "completed");
    assert.equal(mailed(), send_email, send_email ? "emailed too" : "no email");
  }
  delete process.env.RESEND_API_KEY;
  tables.settings[0].email_from = before.from;
  tables.automations = before.automations;
}

// 19b. the first DM opens a link: more can follow, but only after they write back
{
  tables.automations = [{ ...base, id: "l1", media_id: "ML", public_reply_enabled: false, cooldown_hours: 0, resource_url: "https://x.y", steps: [direct, { type: "message", text: "Did it help?", button_action: "none" }] }];
  await processPayload(comment("l-1", "agent", "USER1", "ML"));
  const run = () => tables.runs.find((r) => r.comment_id === "l-1")!;
  assert.equal(run().status, "waiting");
  const sent = sends().length;
  run().data = { opened: true }; // they tapped the link (see /r/[id]), which is no reply
  assert.equal(sends().length, sent, "nothing goes out by itself");
  const opened = tables.events.filter((e) => e.type === "opened").length;
  await processPayload(dm({ message: { mid: "l-reply", text: "thanks!" } }) as any);
  assert.equal(sends().length, sent + 1);
  assert.equal(last().body.message.text, "Did it help?");
  assert.equal(run().status, "completed");
  assert.equal(tables.events.filter((e) => e.type === "opened").length, opened, "the tap isn't counted twice");
}

// 20. permission first, then the email (the default flow)
{
  const person = (over: object) => { tables.contacts.find((c) => c.igsid === "USER1")!.custom = {}; Object.assign(tables.contacts.find((c) => c.igsid === "USER1")!, { email: null, newsletter_status: "none", newsletter_consent_at: null, newsletter_consent_text: null, ...over }); };
  const who = () => tables.contacts.find((c) => c.igsid === "USER1")!;
  const texts = (from: number) => sends().slice(from).map((c) => c.body.message.text ?? c.body.message.attachment.payload.text);
  tables.automations = [{ ...base, id: "a8", media_id: "M8", public_reply_enabled: false, cooldown_hours: 0, resource_url: "https://x.y", steps: defaultSteps() }];
  follows = true;
  const begin = async (id: string) => { await processPayload(comment(id, "agent", "USER1", "M8")); await processPayload(postbackFor("OPEN")); };

  // yes → consent saved → email → link
  person({});
  await begin("p1");
  const ask = last().body.message.attachment.payload;
  assert.match(ask.text, /Want me to add you/);
  assert.deepEqual(ask.buttons.map((b: any) => b.title), ["✅ Yes, I'm in", "⏭️ Maybe later"]);
  assert.equal(who().newsletter_consent_at, null, "nothing saved before they answer");
  let from = sends().length;
  await processPayload(postbackFor("NL_YES"));
  assert.equal(texts(from).length, 1); assert.match(texts(from)[0], /best email/);
  assert.equal(who().newsletter_status, "subscribed"); assert.ok(who().newsletter_consent_at); assert.match(who().newsletter_consent_text, /Want me to add you/);
  from = sends().length;
  await processPayload(dm({ message: { mid: "p1m", text: "Jamie@Example.com" } }));
  assert.equal(who().email, "jamie@example.com");
  assert.equal(texts(from).length, 2); assert.match(texts(from)[0], /Got it/); assert.match(texts(from)[1], /Here you go/);
  assert.equal(tables.runs.at(-1)!.status, "completed");

  // maybe later (tapped or typed) → never asked for the email, still gets the link
  for (const how of ["tap", "type"]) {
    person({});
    await begin(`p2${how}`);
    from = sends().length;
    await processPayload(how === "tap" ? postbackFor("NL_NO") : dm({ message: { mid: "p2m", text: "Maybe later" } }));
    assert.equal(texts(from).length, 2, how); assert.match(texts(from)[0], /No worries/); assert.match(texts(from)[1], /Here you go/);
    assert.equal(who().newsletter_status, "none"); assert.equal(who().email, null);
    assert.equal(tables.runs.at(-1)!.status, "completed");
  }

  // the email is known already: yes is enough
  person({ email: "jamie@example.com" });
  await begin("p3");
  from = sends().length;
  await processPayload(postbackFor("NL_YES"));
  assert.equal(texts(from).length, 2); assert.match(texts(from)[0], /You're in/); assert.match(texts(from)[1], /Here you go/);
  assert.equal(who().newsletter_status, "subscribed");

  // ---- they change their mind: the last button they tap counts
  const answers = () => tables.events.filter((e) => e.run_id === tables.runs.at(-1)!.id && /^newsletter_/.test(e.type)).map((e) => e.type);
  const now = () => { const r = tables.runs.at(-1)!; return [r.status, r.waiting_for ?? null, r.step_index]; };
  const tap = async (action: string) => { from = sends().length; await processPayload(postbackFor(action)); return texts(from); };
  const is = (got: string[], want: RegExp[], what: string) => { assert.equal(got.length, want.length, `${what}: ${got.join(" / ")}`); want.forEach((w, i) => assert.match(got[i], w, what)); };
  const later = () => { tables.runs.at(-1)!.updated_at = new Date(Date.now() - 11_000).toISOString(); }; // more than a double tap

  // yes, then maybe later: what they came for, without the email. Exactly what happened on 30 December: yes, later, yes, yes, later.
  person({});
  await begin("p5");
  await processPayload(postbackFor("NL_YES"));
  is(await tap("NL_NO"), [/No worries/, /Here you go/], "yes, then no");
  assert.deepEqual([who().newsletter_status, who().newsletter_consent_at, who().newsletter_consent_text], ["none", null, null], "their yes is taken back");
  assert.deepEqual(answers(), ["newsletter_declined"]); assert.equal(now()[0], "completed");
  is(await tap("NL_YES"), [/best email/], "and yes again");
  assert.equal(who().newsletter_status, "subscribed"); assert.deepEqual(answers(), ["newsletter_optin"]);
  is(await tap("NL_YES"), [], "a double tap is one tap");
  is(await tap("NL_NO"), [/No worries/, /Here you go/], "no again: the link comes again too, it doesn't stop halfway");
  assert.equal(now()[0], "completed"); assert.equal(who().newsletter_status, "none"); assert.deepEqual(answers(), ["newsletter_declined"]);
  is(await tap("NL_NO"), [], "a double tap on no");
  later(); is(await tap("NL_NO"), [/No worries/, /Here you go/], "the same button a while later: they want to see the link again");
  later(); is(await tap("OPEN"), [/Want me to add you/], "the very first button: from there again"); assert.deepEqual(now(), ["waiting", "newsletter", 2]);

  // yes in the end, with their email
  is(await tap("NL_YES"), [/best email/], "yes in the end");
  later(); is(await tap("NL_YES"), [/best email/], "the question once more");
  from = sends().length;
  await processPayload(dm({ message: { mid: "p5m", text: "jamie@example.com" } }));
  is(texts(from), [/Got it/, /Here you go/], "their email, and the link");
  assert.equal(who().email, "jamie@example.com"); assert.equal(now()[0], "completed");
  is(await tap("NL_NO"), [/No worries/, /Here you go/], "no afterwards"); assert.equal(who().newsletter_status, "none"); assert.equal(who().email, "jamie@example.com");
  is(await tap("NL_YES"), [/You're in/, /Here you go/], "yes afterwards"); assert.equal(who().newsletter_status, "subscribed");
  const counted = tables.events.filter((e) => e.run_id === tables.runs.at(-1)!.id).map((e) => e.type);
  for (const type of ["opened", "follow_confirmed", "email_collected", "newsletter_optin"]) assert.equal(counted.filter((t) => t === type).length, 1, `${type} counts once`);

  // days later the buttons still work, also when they never answered
  person({});
  await begin("p6");
  tables.runs.at(-1)!.status = "expired";
  is(await tap("NL_YES"), [/best email/], "yes after a few days");
  tables.runs.at(-1)!.status = "expired";
  is(await tap("NL_YES"), [/best email/], "asked again after a few days");
  tables.runs.at(-1)!.status = "expired";
  is(await tap("NL_NO"), [/No worries/, /Here you go/], "no after a few days");

  // the very first button, tapped after a few days
  person({});
  await processPayload(comment("p6b", "agent", "USER1", "M8"));
  tables.runs.at(-1)!.status = "expired";
  is(await tap("OPEN"), [/Want me to add you/], "the first button after a few days");
  tables.runs.at(-1)!.status = "completed";

  // written instead of tapped, and an answer that means nothing is still asked again
  person({});
  await begin("p7");
  await processPayload(postbackFor("NL_YES"));
  from = sends().length;
  await processPayload(dm({ message: { mid: "p7a", text: "what do you mean" } }));
  await processPayload(dm({ message: { mid: "p7b", text: "Maybe later" } }));
  is(texts(from), [/valid email/, /No worries/, /Here you go/], "written");

  // yes right after no, while the link is still being sent: nothing gets mixed up
  person({});
  await begin("p8");
  tables.runs.at(-1)!.status = "active"; tables.runs.at(-1)!.step_index = 4;
  setTimeout(() => Object.assign(tables.runs.at(-1)!, { status: "completed", step_index: 5 }), 300);
  is(await tap("NL_YES"), [/best email/], "waits until the link is sent");

  // a message with a button is waiting: yes asks for the email, and that button keeps working
  {
    const [opening, permission, ask, deliver] = (["opening_dm", "newsletter_optin", "ask_email", "deliver"] as const).map((t) => defaultSteps().find((s) => s.type === t)!);
    const more = { type: "message", text: "One more thing", button_action: "next", link_label: "Go on" } as Step;
    tables.automations[0].steps = [opening, permission, ask, more, deliver];
    person({});
    await begin("p9");
    is(await tap("NL_NO"), [/No worries/, /One more thing/], "no");
    is(await tap("NL_YES"), [/best email/], "yes at a later message");
    is(await tap("NL_NO"), [/No worries/, /One more thing/], "and no");
    tables.runs.at(-1)!.status = "expired"; // a tap after a few days goes on too
    is(await tap("NEXT"), [/Here you go/], "the button of that message"); assert.equal(now()[0], "completed");
    is(await tap("NEXT"), [], "a double tap");
    later(); is(await tap("NEXT"), [/Here you go/], "the link once more");
    // two messages with the same kind of button: the words tell which one it was
    tables.automations[0].steps = [opening, { ...more, text: "First", link_label: "To two" } as Step, { ...more, text: "Second", link_label: "To the end" } as Step, deliver];
    const titled = async (title: string) => { later(); from = sends().length; await processPayload(dm({ postback: { mid: `t${Math.random()}`, title, payload: `RUN:${tables.runs.at(-1)!.id}:NEXT` } })); return texts(from); };
    person({});
    await begin("p9b");
    is(await titled("To two"), [/Second/], "first"); is(await titled("To two"), [/Second/], "first again, not the button of the second"); is(await titled("To the end"), [/Here you go/], "second");
    is(await titled("To two"), [/Second/], "and back to the first");
    // the question splits: no after yes goes on with the messages of "no"
    const split = { ...permission, id: "s1", split: true } as Step;
    tables.automations[0].steps = [opening, split, { ...ask, in: "s1.yes" } as Step, { type: "message", text: "For subscribers", button_action: "none", in: "s1.yes" } as Step, { type: "message", text: "No problem at all", button_action: "none", in: "s1.no" } as Step, deliver];
    person({});
    await begin("p10");
    await processPayload(postbackFor("NL_YES"));
    is(await tap("NL_NO"), [/No worries/, /No problem at all/, /Here you go/], "the path of no");
    is(await tap("NL_YES"), [/best email/], "yes after the path of no");
    is(await tap("NL_NO"), [/No worries/, /No problem at all/, /Here you go/], "and the path of no again");
    tables.automations[0].steps = defaultSteps();
  }

  // ---- the owner sends the next message from the inbox
  {
    const { nextMessages, sendNext } = await import("../src/lib/engine-continue");
    const [permission, ask, deliver] = (["newsletter_optin", "ask_email", "deliver"] as const).map((t) => defaultSteps().find((s) => s.type === t)!);
    const more = { type: "message", text: "One more thing", button_action: "next", link_label: "Send it over" } as Step;
    const gate = defaultSteps().find((s) => s.type === "follow_gate")!;
    const start = async (id: string) => {
      for (const r of tables.runs) r.started_at = new Date(Date.now() - 1000).toISOString(); // never two in the same millisecond
      await processPayload(comment(id, "agent", "USER1", "M8"));
    };
    const next = async () => (await nextMessages(who().id)).map((m) => `${m.key}|${m.label ?? ""}|${m.text.slice(0, 12)}`);
    const push = async (key = "") => { from = sends().length; await sendNext(who().id, key); return texts(from); };
    const count = (type: string) => tables.events.filter((e) => e.run_id === tables.runs.at(-1)!.id && e.type === type).length;
    tables.automations[0].steps = [gate, more, permission, ask, deliver];

    // already following, tapped after days, nothing came: the owner sends it on, step by step
    follows = true;
    person({ last_inbound_at: null });
    await start("n1");
    assert.deepEqual(now(), ["waiting", "next", 1]);
    assert.deepEqual(await next(), [], "they never wrote: Instagram doesn't allow it");
    is(await push(), [], "and nothing is sent either");
    tables.runs.at(-1)!.status = "expired";
    Object.assign(who(), { last_inbound_at: new Date(Date.now() - 25 * 3600_000).toISOString() });
    assert.deepEqual(await next(), [], "more than a day ago");
    Object.assign(who(), { last_inbound_at: new Date().toISOString() });
    assert.equal((await next()).length, 1);
    is(await push(), [/Want me to add you/], "the question about emails is next");
    assert.deepEqual(sends().at(-1)!.body.recipient, { id: "USER1" }, "a normal DM, not a second answer to the comment");
    assert.deepEqual([count("opened"), count("next_tapped")], [1, 0], "the tap wasn't theirs, so it isn't counted");
    // their own tap on that question works as always
    is(await tap("NL_YES"), [/best email/], "their own answer");
    // and past the email question the owner sends the link; nobody is signed up without an address
    assert.match((await next())[0], /Here you go/);
    is(await push(), [/Here you go/], "the link");
    assert.equal(who().newsletter_status, "none"); assert.equal(now()[0], "completed");
    assert.deepEqual(await next(), [], "nothing left"); is(await push(), [], "and not twice");

    // the owner never says yes to emails for someone
    person({ last_inbound_at: null });
    await start("n2");
    await processPayload(postbackFor("NEXT"));
    assert.equal(now()[1], "newsletter");
    const both = sends().length; await Promise.all([sendNext(who().id, ""), sendNext(who().id, "")]);
    is(texts(both), [/Here you go/], "a double click sends it once"); assert.equal(who().newsletter_status, "none");

    // from the chat in Instagram on the owner's phone: the words of a button count as a tap
    const echo = (text: string, more: object = {}) => ({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: "BIZ" }, recipient: { id: "USER1" }, message: { mid: `echo${Math.random()}`, is_echo: true, text, ...more } }] }] });
    const phone = async (text: string) => { from = sends().length; await processPayload(echo(text)); return texts(from); };
    person({ last_inbound_at: null });
    await start("n5");
    is(await phone("Send it over"), [], "they never wrote: Instagram doesn't allow it");
    tables.runs.at(-1)!.status = "expired";
    Object.assign(who(), { last_inbound_at: new Date().toISOString() });
    is(await phone("Hey, sorry for the wait! I'll send it over"), [], "an ordinary message starts nothing");
    tables.settings[0].global_pause = true; is(await phone("Send it over"), [], "not while everything is paused"); tables.settings[0].global_pause = false;
    is(await phone("send it over 🙌"), [/Want me to add you/], "the words of the button");
    is(await phone("Want me to add you?"), [], "what the app itself sends starts nothing");
    is(await tap("NL_YES"), [/best email/], "they answer");
    is(await phone("Send it over"), [/Here you go/], "stuck at the email question: an earlier button works too"); assert.equal(now()[0], "completed"); assert.equal(who().newsletter_status, "none");
    is(await phone("Send it over"), [], "a double tap");
    // finished already: the owner can send it again
    later(); is(await phone("Maybe later"), [/Here you go/], "finished: the link once more"); assert.equal(who().newsletter_status, "none");
    later(); is(await phone("Send it over"), [/Want me to add you/], "finished: from an earlier button"); is(await push(), [/Here you go/], "and on");
    later(); is(await phone("See you tomorrow"), [], "an ordinary message still starts nothing"); assert.equal(now()[0], "completed");
    // and if Instagram reports a tap by the owner, it does the same
    person({ last_inbound_at: null });
    await start("n6");
    Object.assign(who(), { last_inbound_at: new Date().toISOString() });
    const own = async (action: string) => { from = sends().length; await processPayload({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: "BIZ" }, recipient: { id: "USER1" }, postback: { mid: `own${Math.random()}`, title: "x", payload: `RUN:${tables.runs.at(-1)!.id}:${action}` } }] }] }); return texts(from); };
    is(await own("NEXT"), [/Want me to add you/], "a tap of the owner");
    is(await own("NL_YES"), [/Here you go/], "never a yes to emails for someone else"); assert.equal(who().newsletter_status, "none");
    assert.equal(tables.contacts.some((c) => c.igsid === "BIZ"), false);

    // several buttons: the owner chooses
    tables.automations[0].steps = [{ ...more, id: "s1", more_buttons: [{ key: "b", label: "Guide", action: "next" }] } as Step, { type: "message", text: "The video", button_action: "none", in: "s1.a" } as Step, { type: "message", text: "The guide", button_action: "none", in: "s1.b" } as Step];
    person({});
    await start("n3");
    Object.assign(who(), { last_inbound_at: new Date().toISOString() });
    assert.deepEqual(await next(), ["a|Send it over|The video", "b|Guide|The guide"]);
    is(await push("c"), [], "a button that doesn't exist"); is(await phone("send it"), [], "not clear which"); is(await phone("Guide"), [/The guide/], "the chosen one, from the phone");
    person({});
    await start("n3b");
    Object.assign(who(), { last_inbound_at: new Date().toISOString() });
    is(await push("b"), [/The guide/], "the chosen one");

    // the conversation stopped, and they tap a button further up: it goes on from there
    tables.automations[0].steps = [gate, more, permission, ask, deliver];
    person({});
    await start("n4");
    await processPayload(postbackFor("NEXT")); await processPayload(postbackFor("NL_YES"));
    is(await tap("FOLLOWED"), [], "a double tap");
    tables.runs.at(-1)!.status = "expired"; later();
    is(await tap("FOLLOWED"), [/One more thing/], "an older button after a few days: from there again"); assert.deepEqual(now(), ["waiting", "next", 1]);
    tables.automations[0].steps = defaultSteps();
  }

  // already a subscriber: no questions at all
  person({ email: "jamie@example.com", newsletter_status: "subscribed" });
  from = sends().length;
  await begin("p4");
  assert.equal(texts(from).length, 2); assert.match(texts(from)[1], /Here you go/);

  assert.equal(missingPermission(defaultSteps()), -1);
  assert.equal(missingPermission(olderSteps), -1);
  assert.equal(missingPermission(olderSteps.slice(0, 4)), 2, "asks for the email without asking permission");
  assert.equal(missingPermission(directSteps()), -1);
}

// a plain DM that matches nothing still gets a name and picture for the inbox, once
{
  tables.contacts = tables.contacts.filter((c) => c.igsid !== "USER1");
  const asked = () => calls.filter((c) => c.path === "/USER1").length;
  const before = asked();
  await processPayload(dm({ message: { mid: "plain1", text: "hello there" } }) as any);
  const c = tables.contacts.find((c) => c.igsid === "USER1")!;
  assert.equal(c.username, "fan", "name is filled in");
  assert.ok(c.custom.pic_at, "picture was looked up");
  assert.equal(asked(), before + 1);
  await processPayload(dm({ message: { mid: "plain2", text: "hello again" } }) as any);
  assert.equal(asked(), before + 1, "not asked again within a day");
  assert.ok(!JSON.stringify(calls).includes("Old reply"), "a message without a keyword is never answered, also with a default reply from an older version");
}

// shared reels, posts and profiles: saved with the message and recognised for the inbox preview
{
  const reel = { type: "ig_reel", payload: { url: "https://www.instagram.com/reel/AbC_12-xyz/?igsh=1", title: "Nice reel" } };
  await processPayload(dm({ message: { mid: "share1", attachments: [reel] } }) as any);
  const saved = tables.messages.find((m) => m.mid === "share1")!;
  assert.deepEqual(sharedItems(saved as any), [{ kind: "reel", url: "https://www.instagram.com/reel/AbC_12-xyz/", cover: "https://www.instagram.com/p/AbC_12-xyz/media/?size=m", title: "Nice reel" }]);
  await processPayload(dm({ message: { mid: "share2", is_unsupported: true } }) as any);
  const unsupported = tables.messages.find((m) => m.mid === "share2")!;
  assert.deepEqual(unsupported.payload, { unsupported: true });
  assert.deepEqual(sharedItems(unsupported as any), []);
  assert.deepEqual(instagramLink("https://instagram.com/Some.One?igsh=x"), { kind: "profile", url: "https://www.instagram.com/some.one/", username: "some.one" });
  assert.equal(instagramLink("https://www.instagram.com/someone/p/AbC_12-xyz/")?.kind, "post");
  for (const no of ["https://www.instagram.com/explore/", "https://instagram.com.evil.test/reel/AbC_12-xyz/", "javascript:alert(1)", "https://www.instagram.com/", null]) assert.equal(instagramLink(no), null, String(no));
  assert.deepEqual(sharedItems({ text: null, payload: { attachments: [{ type: "image", payload: { url: "javascript:alert(1)" } }] } }), []);
  assert.deepEqual(sharedItems({ text: null, payload: { attachments: [{ type: "image", payload: { url: "https://lookaside.fbsbx.com/x?a=1" } }] } })[0].kind, "image");
  assert.deepEqual(textParts("see https://a.test/x. ok"), [{ text: "see " }, { text: "https://a.test/x", href: "https://a.test/x" }, { text: "." }, { text: " ok" }]);
}

// changing one field (Claude tools) changes only that field
assert.deepEqual(automationPatch.parse({ name: "B" }), { name: "B" });
for (const k of Object.keys(automationSchema.shape)) if (k !== "cooldown_hours") assert.ok(k in automationPatch.shape, k);

// one waiting time for all automations, from Settings
{
  const store = db() as any;
  tables.automations = [{ ...base, id: "w1", cooldown_hours: 12, created_at: "2026-01-01" }, { ...base, id: "w2", cooldown_hours: 6, created_at: "2026-01-02" }];
  assert.equal(await savedWait(store), null, "never chosen: automations keep their own");
  assert.equal(await waitHours(store), 6, "shows what the newest one uses");
  assert.equal(await saveWait(store, 48), null);
  assert.equal(await saveWait(store, 0), null, "0 = no waiting");
  assert.equal(await savedWait(store), 0);
  assert.deepEqual(tables.automations.map((a) => a.cooldown_hours), [0, 0], "copied to all of them");
  assert.equal(tables.events.filter((e) => e.type === "wait_hours").length, 1, "only the newest is kept");
  tables.automations = [];
  assert.equal(await waitHours(store), 0, "also without automations");
  assert.deepEqual([cleanWait("24"), cleanWait(""), cleanWait("-1"), cleanWait("abc"), cleanWait(99999), cleanWait(null)], [24, null, null, null, 8760, null]);
}

// "+ Follow check" lands on top and changes nothing else
const { withFollowCheck, lateFollowCheck, newStep } = await import("../src/app/(dashboard)/automations/[id]/steps");
const kinds = (steps: any[]) => steps.map((s) => s.type).join(" ");
const topped = withFollowCheck(directSteps());
assert.equal(kinds(topped), "follow_gate opening_dm");
assert.deepEqual(topped[1], directSteps()[0], "the first message stays as it was");
const lateOne = [...directSteps(), { ...newStep("follow_gate"), text: "mine" }] as any[];
assert.deepEqual([lateFollowCheck(lateOne), lateFollowCheck(topped)], [1, -1]);
assert.equal((withFollowCheck(lateOne)[0] as any).text, "mine", "the owner's own texts stay");
assert.deepEqual([firstDm({ trigger_type: "comment", steps: topped }, 1), firstDm({ trigger_type: "comment", steps: directSteps() }, 0), firstDm({ trigger_type: "comment", steps: [...directSteps(), newStep("deliver")] }, 1), firstDm({ trigger_type: "dm_keyword", steps: directSteps() }, 0)], ["maybe", "yes", null, null]);
{
  const auto = { ...base, id: "a-top", media_id: "MT", steps: topped, resource_url: "https://maps.example/x", cooldown_hours: 0 };
  tables.automations = [auto];
  const eventsOf = (id: string) => tables.events.filter((e) => e.run_id === id).map((e) => e.type);
  // someone new: the check is the one DM after the comment; the link only comes once they follow
  tables.contacts = [];
  follows = false;
  let from = sends().length;
  await processPayload(comment("top1", "agent", "USER1", "MT"));
  let out = sends().slice(from);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].body.recipient, { comment_id: "top1" });
  assert.equal(out[0].body.message.attachment.payload.buttons[1].title, "Send me the link ✅");
  await processPayload(postbackFor("FOLLOWED"));
  assert.match(last().body.message.attachment.payload.text, /can't see your follow/);
  assert.deepEqual(last().body.recipient, { id: "USER1" });
  follows = true;
  from = sends().length;
  await processPayload(postbackFor("FOLLOWED"));
  out = sends().slice(from);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].body.recipient, { id: "USER1" }, "they answered, so a normal DM");
  assert.equal(out[0].body.message.attachment.payload.buttons[0].type, "web_url");
  const done = tables.runs.at(-1)!;
  assert.equal(done.status, "completed");
  assert.equal(eventsOf(done.id).filter((t) => t === "opened").length, 1);
  // a known follower gets the first message right away, as the answer to the comment
  from = sends().length;
  await processPayload(comment("top2", "agent", "USER1", "MT"));
  out = sends().slice(from);
  assert.deepEqual(out.map((c) => c.body.recipient), [{ comment_id: "top2" }]);
  assert.equal(out[0].body.message.attachment.payload.buttons[0].type, "web_url");
  // buttons refused: plain text with the profile, and a reply checks again
  follows = false;
  rejectTemplates = true;
  await processPayload(comment("top3", "agent", "USER1", "MT"));
  rejectTemplates = false;
  assert.deepEqual(last().body.recipient, { comment_id: "top3" });
  assert.match(last().body.message.text, /instagram\.com\/mybiz/);
  follows = true;
  await processPayload(dm({ message: { mid: "top-yes", text: "yes" } }));
  assert.equal(tables.runs.at(-1)!.status, "completed");
  // started by a DM: after the check the "tap to continue" message is skipped
  tables.automations = [{ ...auto, id: "a-top-dm", trigger_type: "dm_keyword", media_id: null, keywords: ["pins"], steps: [newStep("follow_gate"), newStep("opening_dm"), newStep("deliver")] }];
  from = sends().length;
  await processPayload(dm({ message: { mid: "top-dm", text: "pins" } }));
  out = sends().slice(from);
  assert.deepEqual(out.map((c) => c.body.message.attachment.payload.text), ["Here you go 👇"]);
}
{ // every tap on a button that sends the next message is written down once, for the funnel
  const next = (label: string) => ({ type: "message", text: "More?", button_action: "next", link_label: label }) as Step;
  tables.automations = [{ ...tables.automations[0], id: "a-next", trigger_type: "comment", media_id: "MN", keywords: ["agent"], steps: [newStep("follow_gate"), newStep("opening_dm"), next("One"), next("Two"), newStep("deliver")] }];
  tables.contacts = [];
  follows = false;
  await processPayload(comment("next1", "agent", "USER1", "MN"));
  const id = tables.runs.at(-1)!.id;
  follows = true;
  for (const action of ["FOLLOWED", "OPEN", "OPEN", "NEXT", "NEXT", "NEXT"]) await processPayload(postbackFor(action));
  assert.equal(tables.runs.at(-1)!.status, "completed");
  const mine = tables.events.filter((e) => e.run_id === id);
  assert.deepEqual(mine.filter((e) => ["opened", "follow_confirmed", "next_tapped"].includes(e.type)).map((e) => [e.type, e.meta.tap]), [["opened", undefined], ["follow_confirmed", undefined], ["next_tapped", 0], ["next_tapped", 1], ["next_tapped", 2]]);
}
const check = newStep("follow_gate") as any;
assert.deepEqual([check.text, check.profile_button_label, check.confirm_button_label, check.still_not_following_text], ["Quick favor! Tap below to follow, then hit the second button for the link.", "Follow my page", "Send me the link ✅", "I can't see your follow yet. Follow first and tap again 🙏"]);
assert.ok([check.profile_button_label, check.confirm_button_label].every((t) => t.length <= 20), "fits on Instagram's buttons");

console.log(`✅ all flow assertions passed (${calls.length} Instagram API calls simulated)`);

/* ---- what has to be filled in under Settings before an automation can be turned on */
{
  const { missingSetup, complete, cleanDetails } = await import("../src/lib/details");
  const asks = [{ type: "ask_email" }, { type: "deliver", send_email: true }] as any, noMail = [{ type: "ask_email" }, { type: "deliver", send_email: false }] as any;
  assert.equal(missingSetup(directSteps(), { details: false, sender: false }), null, "straight in the DM needs nothing");
  assert.equal(missingSetup(asks, { details: false, sender: true }), "details");
  assert.equal(missingSetup(asks, { details: true, sender: false }), "sender");
  assert.equal(missingSetup(noMail, { details: true, sender: false }), null, "only collecting emails needs no sender");
  assert.equal(missingSetup(asks, { details: true, sender: true }), null);
  assert.equal(complete(cleanDetails({ name: " Anna ", email: "A@B.co" })), true);
  assert.equal(complete(cleanDetails({ name: "Anna" })), false);
}

/* ---- the phone preview says exactly what the real bot says */
{
  const { play } = await import("../src/app/(dashboard)/automations/[id]/play");
  type A = import("../src/app/(dashboard)/automations/[id]/play").Answer;
  const go: A = { do: "go" }, no: A = { do: "no" }, follow: A = { do: "follow" }, says = (text: string): A => ({ do: "text", text });
  const permission = newStep("newsletter_optin"), ask = { ...newStep("ask_email"), allow_skip: true } as Step, deliver = newStep("deliver");
  const opening = { type: "opening_dm", text: "Hey {first_name}!", button_label: "Send it", button_action: "next" } as Step;
  const plain = { ...opening, button_action: "none" } as Step, more = { type: "message", text: "More, {name}?", button_action: "next", link_label: "Go on" } as Step;
  const full = [newStep("follow_gate"), opening, permission, ask, deliver];
  const chats: [string, Step[], boolean, A[], string?][] = [
    ["taps without following, then follows", full, false, [go, go, follow, go, go, go, says("j@x.co")]],
    ["already follows", full, true, [go, go, says("what?"), says("j@x.co")]],
    ["no emails please", full, true, [go, no]],
    ["skips the email", full, true, [go, go, no]],
    ["never gives an email", full, true, [go, go, says("a"), says("b"), says("c"), says("d")]],
    ["types instead of tapping", full, false, [says("hi"), follow, says("done"), says("ok"), says("sure"), says("skip")]],
    ["keeps chatting without following", full, false, [says("1"), says("2"), says("3"), says("4"), go, follow, go]],
    ["an unclear answer about emails", full, true, [go, says("maybe"), says("yes"), says("j@x.co")]],
    ["no button in the first DM", [plain, more, deliver], false, [says("hello"), go]],
    ["the first DM opens the link", [...directSteps(), more], false, [says("thanks")]],
    ["permission after the email", [opening, ask, deliver, permission], false, [go, says("j@x.co"), go]],
    ["started by a DM", [opening, more, deliver], false, [go], "dm_keyword"],
    ["started by a DM, with a check", full, false, [go, follow, go, go, says("j@x.co")], "dm_keyword"],
  ];
  // One message with several buttons: each has a path of its own, and afterwards everyone comes together again.
  const say = (text: string, at?: string, x: object = {}) => ({ type: "message", text, ...(at ? { in: at } : {}), ...x }) as Step;
  const pick = (key: string): A => ({ do: "pick", key });
  const menu = say("What do you want?", undefined, { id: "s1", button_action: "next", link_label: "The guide", more_buttons: [{ key: "b", label: "The video", action: "next" }, { key: "c", label: "My site", action: "link", link_url: "https://me.co" }] });
  const split = [opening, menu, say("Guide", "s1.a"), { ...ask, in: "s1.a" } as Step, say("Video", "s1.b", { id: "s2", button_action: "next", link_label: "Long one", more_buttons: [{ key: "b", label: "Short one", action: "next" }] }), say("Long", "s2.a"), deliver];
  const first = { ...opening, id: "s1", text: "May I?", button_label: "Yes please", more_buttons: [{ key: "b", label: "No thanks", action: "next" }] } as Step;
  const consent = [opening, { ...permission, id: "s1", split: true } as Step, { ...ask, in: "s1.yes" } as Step, say("No emails then", "s1.no"), deliver];
  chats.push(
    ["the first path", split, false, [go, pick("a"), says("j@x.co")]],
    ["the second path, and a path in it", split, false, [go, pick("b"), pick("a")]],
    ["a path without messages goes on after the split", split, false, [go, pick("b"), pick("b")]],
    ["writes the name of a button", split, false, [go, says("video!"), says("2")]],
    ["writes something unclear", split, false, [go, says("hmm"), says("the guide please")]],
    ["the first DM splits", [first, say("Great", "s1.a"), say("Pity", "s1.b"), deliver], false, [pick("b")]],
    ["the first DM splits, answered with a word", [first, say("Great", "s1.a"), say("Pity", "s1.b"), deliver], false, [says("yes")]],
    ["the first DM splits, started by a DM", [first, say("Great", "s1.a"), say("Pity", "s1.b"), deliver], false, [pick("a")], "dm_keyword"],
    ["yes to emails", consent, false, [go, go, says("j@x.co")]],
    ["no to emails has its own message", consent, false, [go, no]],
    ["yes to emails, then writes maybe later", consent, false, [go, go, says("maybe later")]],
    ["the same without a split", [opening, permission, ask, deliver], false, [go, go, says("not now")]],
  );
  // The follow check splits: who just followed had a message already, so they don't get "Hey" again.
  const gate = { ...newStep("follow_gate"), id: "s1", split: true } as Step;
  const followers = [gate, { ...opening, in: "s1.old" } as Step, say("Thanks for following", "s1.new"), deliver];
  chats.push(
    ["just followed", followers, false, [go, follow, go]],
    ["already followed", followers, true, [go]],
    ["just followed, no message of their own", [gate, { ...opening, in: "s1.old" } as Step, deliver], false, [follow, says("done")]],
    ["the check splits, started by a DM", followers, false, [follow, go], "dm_keyword"],
    // The one DM after a comment can be any kind of message.
    ["a check, then permission, then the first message", [newStep("follow_gate"), permission, ask, opening, deliver], true, [go, says("j@x.co"), go]],
    ["the same for a new follower", [newStep("follow_gate"), permission, ask, opening, deliver], false, [follow, go, go, says("j@x.co"), go]],
    ["permission first, answered with a word", [permission, ask, deliver], false, [says("yes"), says("j@x.co")]],
    ["permission first: no", [permission, ask, deliver], false, [no]],
    ["the email question first", [ask, deliver], false, [says("what?"), says("j@x.co")]],
    ["a plain message first", [say("One"), say("Two"), deliver], false, [says("ok")]],
    ["the link first", [deliver, say("Two")], false, [says("ok")]],
    ["a message with a button first", [more, deliver], false, [go]],
    ["a message that splits first", split.slice(1), false, [pick("b"), pick("a")]],
    ["the check splits later on", [opening, { ...gate, id: "s2" } as Step, say("Welcome", "s2.new"), say("Hi again", "s2.old"), deliver], true, [go]],
  );
  let n = 0;
  for (const [name, steps, follower, answers, trigger = "comment"] of chats) {
    const auto = { ...base, id: `play${++n}`, trigger_type: trigger, keywords: ["agent"], match_mode: "contains", media_id: trigger === "comment" ? "MP" : null, steps, resource_url: "https://x.y/z", resource_title: "the map", cooldown_hours: 0 };
    tables.automations = [auto]; tables.contacts = []; tables.runs = [];
    follows = follower;
    const from = sends().length;
    await processPayload(trigger === "comment" ? comment(`play-c${n}`, "agent", "USER1", "MP") : dm({ message: { mid: `play-m${n}`, text: "agent" } }));
    // Instagram can't tell yet if someone who only commented follows; the preview treats "follows you" as someone it does know.
    for (const [k, x] of answers.entries()) {
      const run = tables.runs.at(-1)!;
      if (x.do === "follow") follows = true;
      else if (x.do === "text") await processPayload(dm({ message: { mid: `play-${n}-${k}`, text: x.text } }));
      else if (x.do === "pick") await processPayload(postbackFor(`PICK.${(steps as any)[run.step_index].id}.${x.key}`));
      else if (x.do !== "link") await processPayload(postbackFor(x.do === "no" ? (run.waiting_for === "email" ? "SKIP_EMAIL" : "NL_NO") : { open: "OPEN", next: "NEXT", follow: "FOLLOWED", newsletter: "NL_YES" }[run.waiting_for as string]!));
    }
    const real = sends().slice(from).map(({ body: { message: m } }) => {
      const t = m.attachment?.payload;
      return [t?.text ?? m.text, ...(t?.buttons ?? m.quick_replies ?? []).map((b: any) => b.title)].join(" | ");
    });
    const shown = play(auto as any, follower, answers, () => "");
    const preview = shown.items.flatMap((i) => (i.kind === "mine" ? [[i.text, ...[...(i.buttons ?? []), ...(i.chips ?? [])].map((b) => b.label)].join(" | ").replace("John Doe", "Jamie Fan").replace("john.doe", "fan").replace("John", "Jamie")] : []));
    assert.deepEqual(preview, real, name);
    assert.equal(shown.waiting?.for ?? null, tables.runs.at(-1)!.waiting_for ?? null, `${name}: waits for the same`);
    assert.ok(real.length > 1, name);
  }
  // the very first DM really goes out as the answer to the comment, also when Instagram refuses its buttons
  for (const refuse of [false, true]) {
    tables.automations = [{ ...base, id: "nl-first", trigger_type: "comment", media_id: "MP", keywords: ["agent"], steps: [permission, ask, deliver], resource_url: "https://x.y/z", cooldown_hours: 0 }]; tables.contacts = []; tables.runs = [];
    rejectTemplates = refuse;
    await processPayload(comment(`nl-first-${refuse}`, "agent", "USER1", "MP"));
    rejectTemplates = false;
    assert.deepEqual(sends().at(-1)!.body.recipient, { comment_id: `nl-first-${refuse}` });
    if (refuse) assert.match(sends().at(-1)!.body.message.text, /Reply "yes" or "no"/);
    await processPayload(postbackFor("NL_YES"));
    assert.ok(sends().at(-1)!.body.recipient.id, "after the answer, normal DMs");
    assert.equal(tables.events.filter((e) => e.run_id === tables.runs[0].id && e.type === "opened").length, 1);
  }
  // a double tap on another choice does nothing; a while later it sends that one
  tables.automations = [{ ...base, id: "old", trigger_type: "comment", media_id: "MP", keywords: ["agent"], steps: split, resource_url: "https://x.y/z", cooldown_hours: 0 }]; tables.contacts = []; tables.runs = [];
  await processPayload(comment("old1", "agent", "USER1", "MP"));
  await processPayload(postbackFor("OPEN"));
  await processPayload(postbackFor("PICK.s1.b"));
  const sent = sends().length;
  await processPayload(postbackFor("PICK.s1.a"));
  assert.equal(sends().length, sent);
  assert.equal(tables.events.filter((e) => e.type === "next_tapped").at(-1)!.meta.pick, "s1.b");
  tables.runs.at(-1)!.updated_at = new Date(Date.now() - 11_000).toISOString();
  await processPayload(postbackFor("PICK.s1.a"));
  assert.ok(sends().length > sent); assert.equal(tables.events.filter((e) => e.type === "next_tapped").at(-1)!.meta.pick, "s1.a");

  /* ---- a draft can always be saved, and says what is left before it can go live */
  const half = [{ ...newStep("message") }, { ...newStep("message"), text: "Hi", button_action: "link", link_label: "Open", link_url: "not a link" }, { type: "tag", tag: "" }, { ...menu, more_buttons: [{ key: "b", label: "x".repeat(30), action: "link", link_url: "a b" }] }, { type: "delay", seconds: 0 }] as Step[];
  assert.deepEqual(half.map((s) => draftStep(s)), half, "kept exactly as it was typed");
  assert.deepEqual([draftStep({ type: "nonsense" }), draftStep({ ...newStep("message"), id: "NOT OK!" }), draftStep(null), draftStep({ type: "message" })], [null, null, null, null]);
  assert.deepEqual(flowProblems({ trigger_type: "dm_keyword", steps: half }).map((p) => p.step), [0, 1, 2, 3, 4]);
  assert.deepEqual(flowProblems({ trigger_type: "dm_keyword", match_mode: "contains", keywords: [" "], steps: [say("x")] }).map((p) => p.message), ["Add a keyword first."]);
  assert.deepEqual(flowProblems({ trigger_type: "dm_keyword", steps: [say("x", undefined, { button_action: "link", link_label: "Go", link_url: "drive.google.com/x" })] }), [], "a link without https:// is completed when saving");

  /* ---- moving, adding and removing messages in a conversation that splits */
  const { addButton, append, below, move, insert, removeButton, splitAnswers, tidy, without } = await import("../src/app/(dashboard)/automations/[id]/paths");
  const names = (list: Step[]) => list.map((s) => `${"text" in s ? s.text.split(" ")[0] : s.type}${s.in ? `@${s.in}` : ""}`).join(" ");
  const base2 = tidy([say("Q", undefined, { id: "s1", button_action: "next", link_label: "A", more_buttons: [{ key: "b", label: "B", action: "next" }] }), say("a1", "s1.a"), say("b1", "s1.b"), say("end")]);
  assert.equal(names(base2), "Q a1@s1.a b1@s1.b end");
  assert.equal(names(move(base2, 1, 1)!), "Q b1@s1.b end".replace("Q", "Q a1@s1.b"));
  assert.equal(names(move(base2, 3, -1)!), "Q a1@s1.a b1@s1.b end@s1.b");
  assert.equal(names(move(base2, 1, -1)!), "a1 Q b1@s1.b end");
  assert.equal(names(move(base2, 0, 1)!), "end Q a1@s1.a b1@s1.b", "a message takes its paths along");
  assert.equal(move(base2, 0, -1), null);
  assert.equal(names(append(base2, say("new"), "s1.a")), "Q a1@s1.a new@s1.a b1@s1.b end");
  assert.equal(names(removeButton(base2, 0, "b")), "Q a1 end", "one button left: its messages simply come next");
  assert.equal(names(removeButton(base2, 0, "a")), "Q b1 end");
  assert.equal(names(without(base2, 0)), "end");
  assert.equal(below(base2, 0), 2);
  const own = tidy(splitAnswers(tidy([opening, permission, ask, deliver]), 1));
  assert.deepEqual(own.map((s) => [s.type, s.in]), [["opening_dm", undefined], ["newsletter_optin", undefined], ["ask_email", "s2.yes"], ["deliver", undefined]]);
  assert.deepEqual(tidy(own.map((s) => (s.type === "newsletter_optin" ? { ...s, split: false } : s))).map((s) => s.in), [undefined, undefined, undefined, undefined], "and back again");
  assert.equal(names(insert(base2, say("new"), "s1.b", "s3")), "Q a1@s1.a new@s1.b b1@s1.b end", "right before a message on a path");
  assert.equal(names(insert(base2, say("new"), undefined, "s4")), "Q a1@s1.a b1@s1.b new end");
  assert.equal(names(insert(base2, say("new"), "s1.a")), "Q a1@s1.a new@s1.a b1@s1.b end");
  const checked = tidy(splitAnswers(tidy([newStep("follow_gate"), ...directSteps()]), 0)) as any[];
  assert.deepEqual(checked.map((s) => [s.type, s.in]), [["follow_gate", undefined], ["opening_dm", "s1.old"], ["message", "s1.new"]]);
  assert.deepEqual([checked[2].button_action, checked[2].link_label], ["link", "Open it"]);
  assert.deepEqual(flowProblems({ trigger_type: "comment", steps: checked, resource_url: "https://x.y" }), []);
  assert.ok(automationSchema.safeParse({ name: "x", steps: checked }).success);
  assert.deepEqual(tidy(checked.map((s, i) => (i ? s : { ...s, split: false }))).map((s) => [s.type, s.in]), [["follow_gate", undefined], ["opening_dm", undefined]], "and back again");
  const three = tidy(append(base2.map((s, i) => (i ? s : addButton(s as any))), say("c1"), "s1.c"));
  assert.equal(names(removeButton(three, 0, "a")), "Q b1@s1.a c1@s1.c end", "the others keep their own messages");
  /* ---- branches, and several messages at once */
  const { addBranch, branchKinds, canGo, duplicate, liveSteps, looseSteps, moveTo, together, withBelow } = await import("../src/app/(dashboard)/automations/[id]/paths");
  const hii = { ...newStep("follow_gate"), text: "Hii {first_name}! Follow?" } as Step;
  const real = tidy([hii, say("Thanks", undefined, { button_action: "next", link_label: "Send it over" }), permission, ask, deliver]);
  assert.deepEqual(branchKinds(real, { before: "s2" }), ["follow"].concat("button"));
  const two = addBranch(real, { before: "s2" }, "follow", newStep) as any[];
  assert.deepEqual(two.map((s) => [s.type, s.in]), [["follow_gate", undefined], ["message", "s1.old"], ["message", "s1.new"], ["newsletter_optin", undefined], ["ask_email", undefined], ["deliver", undefined]], "both ways get their own copy, the rest stays for everyone");
  assert.deepEqual([two[1].text, two[2].text, two[1].link_label], ["Hey {first_name}! 👋 Thanks", "Thanks", "Send it over"], "who already follows is greeted there");
  assert.equal(new Set(two.map((s) => s.id)).size, 6);
  assert.deepEqual(flowProblems({ trigger_type: "comment", steps: two, resource_url: "https://x.y" }), []);
  const line3 = tidy([say("one"), say("two"), say("three")]);
  const tapped = addBranch(line3, { before: "s2" }, "button", newStep) as any[];
  assert.deepEqual([names(tapped), tapped[0].link_label, tapped[0].more_buttons[0].label], ["one two@s1.a three", "Option 1", "Option 2"]);
  assert.equal(names(addBranch(line3, {}, "follow", newStep).slice(0, 4)), `one two three ${(newStep("follow_gate") as any).text.split(" ")[0]}`);
  assert.equal((addBranch(line3, {}, "follow", newStep)[3] as any).split, true);
  assert.deepEqual(addBranch(tidy([permission, ask, deliver]), { before: "s2" }, "email", newStep).map((s) => s.in), [undefined, "s1.yes", undefined]);
  const third = addBranch(base2, { path: "s1.a" }, "button", newStep); assert.equal(names(third), "Q a1@s1.a b1@s1.b end"); assert.equal((third[1] as any).more_buttons.length, 1);

  assert.deepEqual(withBelow(base2, new Set(["s1"])), ["s1", "s2", "s3"]);
  const dup = duplicate(base2, new Set(["s1", "s2", "s3"]));
  assert.equal(names(dup.steps), "Q a1@s1.a b1@s1.b end Q@loose1.a a1@s5.a b1@s5.b"); assert.deepEqual([...dup.copied], ["s5", "s6", "s7"]);
  assert.equal(names(liveSteps(dup.steps)), names(base2)); assert.equal(looseSteps(dup.steps).length, 3);
  assert.equal(names(duplicate(dup.steps, new Set(["s6"])).steps), "Q a1@s1.a b1@s1.b end Q@loose1.a a1@s5.a b1@s5.b a1@loose2.a");
  assert.equal(names(moveTo(dup.steps, dup.copied, {})), "Q a1@s1.a b1@s1.b end Q a1@s5.a b1@s5.b", "a loose branch at the end");
  assert.equal(names(moveTo(dup.steps, dup.copied, { path: "s1.b", before: "s3" })), "Q a1@s1.a Q@s1.b a1@s5.a b1@s5.b b1@s1.b end", "or in between, on a path");
  assert.equal(names(moveTo(base2, new Set(["s2", "s4"]), { path: "s1.b" })), "Q b1@s1.b a1@s1.b end@s1.b", "cards from two places become one piece");
  assert.equal(canGo(base2, new Set(["s1", "s2", "s3"]), { path: "s1.b" }), false); assert.equal(moveTo(base2, new Set(["s1", "s2", "s3"]), { path: "s1.b" }), base2);
  assert.equal(names(move(dup.steps, 5, -1)!), "Q a1@s1.a b1@s1.b end a1@loose1.a Q@loose1.a b1@s5.b", "a loose branch works like the rest");
  assert.equal(names(without(dup.steps, 0)), "end Q@loose1.a a1@s5.a b1@s5.b");
  const copied = duplicate(tidy([opening, deliver]), new Set(["s1"])).steps[2] as any;
  assert.deepEqual([copied.type, copied.link_label, copied.button_action, copied.button_label], ["message", (opening as any).button_label, "next", undefined], "never a second first message");
  const back = together([...base2, say("extra", undefined, { id: "s6" })], looseSteps(dup.steps));
  assert.equal(new Set(back.map((s) => s.id)).size, back.length); assert.equal(looseSteps(back).length, 3, "ids that were used meanwhile don't break a loose branch");

  assert.deepEqual(flowProblems({ trigger_type: "dm_keyword", steps: [say("x", "s9.a")] }).map((p) => p.message), ["This message belongs to a button that isn't there."]);
  assert.deepEqual(flowProblems({ trigger_type: "dm_keyword", steps: split, resource_url: "https://x.y" }), []);
  assert.ok(automationSchema.safeParse({ name: "x", steps: split }).success);
}

/* ---- one automation that starts with a comment, a DM and a story reply */
{
  const { otherTriggers, saveTriggers, sortTriggers, withTriggers } = await import("../src/lib/triggers");
  const { addWords } = await import("../src/app/(dashboard)/automations/[id]/keyword-box");
  const { when } = await import("../src/app/(dashboard)/automations/describe");
  const { funnelStages } = await import("../src/lib/funnel-shape");
  const { db } = await import("../src/lib/supabase/admin");
  assert.deepEqual(sortTriggers(["story_reply", "comment", "nonsense", "dm_keyword", "comment"]), { trigger_type: "comment", also: ["dm_keyword", "story_reply"], stories: [] });
  assert.equal(sortTriggers(["nonsense", undefined]), null);
  assert.deepEqual(addWords(["Guide"], " guide, two  words ,GUIDE,🔥,🔥"), ["Guide", "two words", "🔥"], "capitals make no second word");

  const many = { ...tables.automations[0], id: "many", active: true, trigger_type: "comment", keywords: ["Multi"], match_mode: "contains", media_id: "M77", cooldown_hours: 0, public_reply_enabled: false, resource_url: "https://x.y", steps: [newStep("opening_dm"), { ...newStep("message"), text: "Next one" }] } as any;
  tables.automations = [many];
  const from = async (who: string, message: object) => { const n = sends().length; await processPayload({ object: "instagram", entry: [{ id: "BIZ", messaging: [{ sender: { id: who }, recipient: { id: "BIZ" }, timestamp: 1, message }] }] } as any); return sends().slice(n); };
  const story = { reply_to: { story: { id: "st1" } } };
  assert.equal((await from("T1", { mid: "t1", text: "MULTI" })).length, 0, "only a comment starts it so far");
  assert.equal(await saveTriggers(db(), "many", { also: ["dm_keyword"], stories: [] }), null);
  assert.equal(await saveTriggers(db(), "many", { also: ["story_reply"], stories: [] }), null);
  assert.deepEqual([...(await otherTriggers(db()))], [["many", { also: ["story_reply"], stories: [] }]], "saving again replaces it");
  assert.equal((await from("T2", { mid: "t2", text: "multi" })).length, 0);
  assert.deepEqual((await from("T3", { mid: "t3", text: "multi please", ...story })).map((s) => s.body.message.text), ["Next one"], "a story reply: they wrote first, so no first button");
  await saveTriggers(db(), "many", { also: ["dm_keyword", "story_reply"], stories: [] });
  assert.deepEqual((await from("T4", { mid: "t4", text: "MuLtI" })).map((s) => s.body.message.text), ["Next one"]);
  assert.equal(tables.events.filter((e) => e.type === "keyword_matched").at(-1)!.meta.trigger, "dm_keyword");
  assert.equal((await from("T5", { mid: "t5", text: "hello" })).length, 0, "another word starts nothing");
  const n = sends().length;
  await processPayload(comment("c-many", "multi", "T6", "M77"));
  assert.deepEqual(sends().slice(n).map((s) => s.body.recipient), [{ comment_id: "c-many" }], "and a comment still does");
  many.steps = [{ ...newStep("message"), text: "Hi" }];
  const answers = tables.events.filter((e) => e.type === "opened").length;
  await from("T7", { mid: "t7", text: "multi" });
  assert.equal(tables.events.filter((e) => e.type === "opened").length, answers + 1, "who wrote first counts as answered, so the results add up");
  const [full] = await withTriggers(db(), [many]);
  assert.equal(when(full), "Someone comments, sends you a DM or replies to any story with “Multi”");
  assert.equal(funnelStages(full)[0].label, "Sent the word");
  await saveTriggers(db(), "many", { also: [], stories: [] });
  assert.equal((await otherTriggers(db())).size, 0);

  // Stories: any one, or only the chosen one. The most precise automation answers.
  const { clashOf } = await import("../src/lib/clash");
  const { matchStrength } = await import("../src/lib/keywords");
  assert.deepEqual(sortTriggers(["story_reply"], ["12", "12", "x;y", 5])?.stories, ["12"]); assert.deepEqual(sortTriggers(["comment"], ["12"])?.stories, []);
  assert.deepEqual([matchStrength("a free guide", ["guide"]), matchStrength("a free guide", ["guide", "free guide"]), matchStrength("x", [], "any"), matchStrength("guides", ["guide"])], [5, 10, 0, -1]);
  const on = (id: string, say: string, more: object = {}) => ({ ...many, id, name: id, trigger_type: "story_reply", media_id: null, keywords: ["Guide"], steps: [{ ...newStep("message"), text: say }], ...more }) as any;
  tables.automations = [on("text", "any text", { match_mode: "any" }), on("all", "any story"), on("one", "this story"), on("long", "longer", { keywords: ["free guide"] })];
  await saveTriggers(db(), "one", { also: [], stories: ["111"] });
  let k = 0;
  const reply = async (text: string, id: string) => { k++; return (await from(`S${k}`, { mid: `s${k}`, text, reply_to: { story: { id } } })).map((s) => s.body.message.text); };
  assert.deepEqual(await reply("guide", "111"), ["this story"], "the chosen story goes before any story");
  assert.deepEqual(await reply("GUIDE", "222"), ["any story"], "a story of later");
  assert.deepEqual(await reply("free guide", "222"), ["longer"], "the longest keyword");
  assert.deepEqual(await reply("hello", "222"), ["any text"], "a keyword goes before any text");

  // The same keyword in the same place: only one can be on.
  const a1 = on("a1", "", { stories: ["1"] });
  assert.match(clashOf(a1, [on("b", "", { keywords: ["GUIDE!"], stories: ["2", "1"] })])!.text, /“Guide” already starts “b” on the same story/);
  assert.equal(clashOf(a1, [a1]), null, "never with itself");
  assert.equal(clashOf(a1, [on("b", "", { stories: ["2"] })]), null, "another story");
  assert.equal(clashOf(a1, [on("b", "", { stories: [] })]), null, "one story goes before any story");
  assert.equal(clashOf(on("a", ""), [on("b", "", { keywords: ["Other"] })]), null, "another keyword on every story");
  assert.ok(clashOf(on("a", ""), [on("b", "")]));
  assert.ok(clashOf(on("a", "", { match_mode: "any" }), [on("b", "", { match_mode: "any" })])); assert.equal(clashOf(on("a", "", { match_mode: "any" }), [on("b", "")]), null);
  const reel = (id: string, media_id: string | null, more: object = {}) => on(id, "", { trigger_type: "comment", media_id, ...more });
  assert.ok(clashOf(reel("a", "7,8"), [reel("b", "8")])); assert.equal(clashOf(reel("a", "7"), [reel("b", "8")]), null); assert.equal(clashOf(reel("a", "7"), [reel("b", null)]), null);
  assert.equal(clashOf(reel("a", "none"), [reel("b", "none")]), null, "a draft without a reel");
  assert.match(clashOf(reel("a", "7", { also: ["dm_keyword"] }), [reel("b", "8", { also: ["dm_keyword"] })])!.text, /for DMs/);
  console.log("✅ one automation with several triggers");
}
