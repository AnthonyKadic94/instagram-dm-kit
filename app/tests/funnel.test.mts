import assert from "node:assert/strict";
import { aboutStage, buildFunnels, funnelStages, rate, type FunnelEvent } from "../src/lib/funnel-shape";
import type { Automation, Step } from "../src/lib/types";

const step = (s: object) => s as Step;
const email = [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "next" }), step({ type: "follow_gate", text: "" }), step({ type: "ask_email", text: "" }), step({ type: "deliver", text: "", button_label: "Open" })];
const a = (o: object) => ({ trigger_type: "comment", match_mode: "exact", media_id: "r1,r2", steps: email, ...o }) as Automation;
assert.deepEqual(funnelStages(a({})).map((s) => s.key), ["start", "opened", "follow", "email", "link"]);
assert.deepEqual(funnelStages(a({ steps: [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "link" })] })).map((s) => s.key), ["start", "link"]);
assert.deepEqual(funnelStages(a({ steps: [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "link" }), step({ type: "ask_email", text: "" })] })).map((s) => s.key), ["start", "link", "email"]);
assert.deepEqual(funnelStages(a({ trigger_type: "dm_keyword" })).map((s) => s.key), ["start", "follow", "email", "link"]);

// Every place where someone can stop is a stage, in the order of the messages.
const open = step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "next" }), gate = step({ type: "follow_gate", text: "" }), next = (link_label?: string) => step({ type: "message", text: "x", button_action: "next", link_label }), end = step({ type: "deliver", text: "", button_label: "Open" });
const labels = (steps: Step[], o = {}) => funnelStages(a({ steps, ...o })).map((s) => s.label);
assert.deepEqual(labels([open, next("Tell me more"), gate, next(), end]), ["Commented the word", "Tapped the DM button", "Tapped “Tell me more”", "Follows you", "Tapped “Next”", "Clicked the link"]);
assert.deepEqual(labels([gate, open, end]), ["Commented the word", "Follows you", "Tapped the DM button", "Clicked the link"]);
assert.deepEqual(labels([gate, open, end], { trigger_type: "dm_keyword" }), ["Sent you the word", "Follows you", "Clicked the link"]);
assert.deepEqual(labels([open, end, next("Last")]), ["Commented the word", "Tapped the DM button", "Clicked the link"], "a next button without a next message does nothing");
{
  const ev = (run_id: string, type: string, tap?: number): FunnelEvent => ({ type, run_id, contact_id: run_id, media_id: "r1", tap });
  const count = (steps: Step[], list: FunnelEvent[]) => buildFunnels(a({ media_id: "r1", steps }), list, null, [])[0].stages.slice(1).map((s) => s.value);
  // 1 stops at the first next button, 2 at the follow check, 3 at the second button, 4 does everything, 5 did everything before taps were written down
  assert.deepEqual(count([open, next("A"), gate, next("B"), end], [
    ...["1", "2", "3", "4", "5"].flatMap((r) => [ev(r, "keyword_matched"), ev(r, "opened")]),
    ...["2", "3", "4"].map((r) => ev(r, "next_tapped", 1)), ...["3", "4", "5"].map((r) => ev(r, "follow_confirmed")),
    ev("4", "next_tapped", 2), ev("4", "next_tapped", 2), ev("4", "link_clicked"), ev("5", "link_clicked"),
  ]), [5, 5, 4, 3, 2, 2]);
  // Check first. 1 taps the check without following, 2 follows and stops, 3 followed already and taps, 4 follows and taps
  assert.deepEqual(count([gate, open, end], [
    ...["1", "2", "3", "4"].map((r) => ev(r, "keyword_matched")), ev("1", "opened"), ev("2", "opened"), ev("2", "follow_confirmed"),
    ev("3", "follow_confirmed"), ev("3", "opened"), ev("4", "opened"), ev("4", "follow_confirmed"), ev("4", "next_tapped", 0), ev("4", "link_clicked"),
  ]), [4, 3, 2, 1]);
}

const e = (type: string, media_id: string, run_id: string | null = null): FunnelEvent => ({ type, media_id, run_id, contact_id: "c" });
const events = [
  ...Array.from({ length: 4 }, () => e("keyword_matched", "r1")), e("keyword_matched", "r2"),
  e("opened", "r1", "1"), e("opened", "r1", "1"), e("opened", "r1", "2"), e("opened", "r2", "3"),
  e("email_collected", "r1", "1"), e("link_clicked", "r1", "1"), e("link_clicked", "r1", "1"),
];
const [all, r1, r2, none] = buildFunnels(a({}), events, { r1: 1000, r2: 500, x: 9 }, ["x", "r1", "r2"]);
const v = (f: typeof all) => f.stages.map((s) => s.value);
assert.deepEqual(v(all), [1500, 5, 3, 0, 1, 1]);
assert.deepEqual(v(r1), [1000, 4, 2, 0, 1, 1]);
assert.deepEqual(v(r2), [500, 1, 1, 0, 0, 0]);
assert.equal(none, undefined);
v(all).forEach((n, i) => assert.equal(n, v(r1)[i]! + v(r2)[i]!, "all reels = the reels added up"));
const any = buildFunnels(a({ media_id: null }), events, { r1: 1000, r2: 500, x: 9 }, ["x", "r1", "r2"]);
assert.equal(any[0].stages[0].value, 1509, "any post: views of all posts");
assert.equal(any.length, 3);
assert.equal(buildFunnels(a({}), events, null, [])[0].stages[0].value, null);
assert.equal(buildFunnels(a({ trigger_type: "dm_keyword" }), [], null, [])[0].stages[0].key, "start");

assert.deepEqual([rate(1000, 4), rate(1500, 50), rate(4, 2), rate(0, 0), rate(null, 3), rate(2, 3), rate(5, 5), rate(5, 0), rate(1e6, 3)], ["0.40%", "3.3%", "50%", "–", "–", "100%+", "100%", "0%", "<0.01%"]);
{
  // "Follows you" says who already did, once per conversation, also per period and for several automations together.
  const days = Array.from({ length: 364 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const ev = (run_id: string, day: number, already?: boolean): FunnelEvent => ({ type: "follow_confirmed", run_id, contact_id: run_id, media_id: "r1", already, created_at: `${days[day]}T12:00:00Z` });
  const [f] = buildFunnels(a({ media_id: "r1" }), [ev("1", 10, true), ev("2", 362, true), ev("2", 363, true), ev("3", 363)], null, [], days);
  const say = (stages: typeof f.stages, period: "" | "week" = "") => aboutStage(during(stages, period).find((s) => s.key === "follow")!, period);
  assert.equal(say(f.stages), "2 already followed you, 1 followed after the app asked.");
  assert.equal(say(f.stages, "week"), "1 already followed you, 1 followed after the app asked.");
  const both = together([{ comment: true, funnels: [f, f] }, { comment: true, funnels: [f, f] }]).funnels[0];
  assert.equal(say(both.stages), "4 already followed you, 2 followed after the app asked.");
  assert.equal(say(both.stages, "week"), "2 already followed you, 2 followed after the app asked.");
  for (const s of [...f.stages, ...both.stages]) assert.ok(aboutStage(s).endsWith("."), s.key);
}
console.log("✅ funnel: all checks passed");

// The dummy automation: all reels = the reels added up, and every step is smaller than the one before.
import { exampleData } from "../src/lib/example";
const reel = (id: string) => ({ id, media_product_type: "REELS", caption: id }) as never;
for (const [media, seen] of [[["a", "b", "c", "d"], { a: 5, b: 900000, c: 40000, d: 70000 }], [["a"], null], [[], null]] as const) {
  const set = exampleData(media.map(reel), seen as never);
  const [sum, ...each] = set.automations[0].funnels.map((f) => f.stages.map((s) => s.value!));
  if (each.length) assert.deepEqual(sum, sum.map((_, i) => each.reduce((n, r) => n + r[i], 0)));
  for (const r of [sum, ...each]) r.forEach((x, i) => assert.ok(!i || x < r[i - 1]));
  if (seen) assert.deepEqual(set.automations[0].funnels.map((f) => f.key), ["", "b", "d", "c"], "most viewed first");
}
{
  const [all] = exampleData(["a", "b", "c"].map(reel), { a: 30_800_000, b: 1_820_000, c: 1_380_000 }).automations[0].funnels;
  const n = all.stages.map((s) => s.value!);
  console.log("dummy funnel:", n.join(" → "), "|", n.slice(1).map((x, i) => rate(n[i], x)).join(" "));
  assert.ok(n[1] > 19_000 && n[1] < 21_000, "about 20,000 comments on 34M views");
}
console.log("✅ dummy automation: numbers add up");

// Editing the dummy automation
import { cleanExample, EXAMPLE } from "../src/lib/example";
assert.deepEqual(cleanExample(null), EXAMPLE);
assert.deepEqual(cleanExample({ name: "  Example guide 2 ", word: "", button: "x".repeat(50), reels: ["a", "a", 5, "b;c"], rates: [1, 50, 0, 10] }), { name: "Example guide 2", word: "AGENT", button: "x".repeat(20), reels: ["a"], rates: null });
{
  const set = exampleData(["a", "b", "c"].map(reel), { a: 10000, b: 90000, c: 5 }, cleanExample({ name: "Mine", reels: ["c", "a", "gone"], rates: [2, 50, 50, 50] }));
  assert.equal(set.automations[0].name, "Mine");
  assert.deepEqual(set.automations[0].funnels.map((f) => [f.key, ...f.stages.map((s) => s.value)]), [["", 10005, 200, 100, 50, 25], ["c", 5, 0, 0, 0, 0], ["a", 10000, 200, 100, 50, 25]]);
}
console.log("✅ editing the dummy automation");

// Actions per day
import { lastDays } from "../src/lib/days";
{
  const days = lastDays(3, Date.parse("2026-12-23T23:30:00Z")); // already the 24th in Brussels
  assert.deepEqual(days, ["2026-12-22", "2026-12-23", "2026-12-24"]);
  const e = (type: string, run_id: string, created_at: string) => ({ type, run_id, contact_id: run_id, media_id: "a", created_at });
  const [all] = buildFunnels(a({ media_id: "a", steps: [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "link" })] }), [
    e("keyword_matched", "0", "2026-11-01T10:00:00Z"), e("keyword_matched", "1", "2026-12-22T10:00:00Z"), e("keyword_matched", "2", "2026-12-22T23:30:00Z"),
    e("link_clicked", "1", "2026-12-23T10:00:00Z"), e("link_clicked", "1", "2026-12-24T10:00:00Z"),
  ], null, [], days, { a: [null, 5, 7] });
  assert.deepEqual(all.daily[0].perDay, [null, 5, 7]);
  assert.deepEqual(all.daily[1].perDay, [1, 1, 0]); // the old one is in the funnel, not in the chart
  assert.equal(all.stages.find((s) => s.key === "start")!.value, 3);
  assert.deepEqual(all.daily.at(-1)!.perDay, [0, 1, 0]); // tapped twice counts once, on the first day
  const set = exampleData(["a", "b", "c"].map(reel), { a: 30_800_000, b: 1_820_000, c: 1_380_000 });
  for (const f of set.automations[0].funnels) f.daily.forEach((d, i) => {
    assert.equal(d.perDay.length, set.days.length);
    assert.ok(d.perDay.every((n) => n! >= 0));
    assert.equal(d.perDay.reduce<number>((x, y) => x + y!, 0), f.stages[i].value);
  });
}
console.log("✅ actions per day add up to the funnel");

// All automations together
import { together } from "../src/lib/funnel-shape";
{
  const n = (type: string, reel: string, who: string): FunnelEvent => ({ type, media_id: reel, run_id: who, contact_id: who });
  const views = { r1: 1000, r2: 500, r3: 200 };
  const set = (id: string, o: object, ev: FunnelEvent[]) => ({ id, comment: (o as { trigger_type?: string }).trigger_type !== "dm_keyword", anyPost: (o as { media_id?: unknown }).media_id === null, funnels: buildFunnels(a(o), ev, views, ["r1", "r2", "r3"]) });
  const one = set("1", { media_id: "r1,r2" }, [n("keyword_matched", "r1", "x"), n("keyword_matched", "r2", "y"), n("opened", "r1", "x"), n("follow_confirmed", "r1", "x"), n("link_clicked", "r1", "x")]);
  const two = set("2", { media_id: "r2,r3", match_mode: "any", steps: [open, next("More"), end] }, [n("keyword_matched", "r2", "z"), n("keyword_matched", "r3", "w"), n("opened", "r3", "w")]);
  const dm = set("3", { trigger_type: "dm_keyword", media_id: null }, [n("keyword_matched", "r1", "q")]);
  const sum = together([one, two, dm]);
  const show = (f: { stages: { label: string; value: number | null }[] }) => f.stages.map((s) => `${s.label} ${s.value}`);
  assert.deepEqual(show(sum.funnels[0]), ["Views 1700", "Commented 4", "Tapped the DM button 2", "Clicked the link 1"], "r2 is seen once, the DM automation has no reel, and a step that only one has is left out");
  assert.deepEqual(sum.funnels.map((f) => f.key), ["", "r1", "r2", "r3"]);
  assert.deepEqual(show(sum.funnels[2]), ["Views 500", "Commented 2", "Tapped the DM button 0", "Clicked the link 0"]);
  assert.deepEqual(sum.funnels[1], one.funnels[1], "a reel with one automation keeps all its steps");
  assert.deepEqual(together([one]).funnels[0].stages.map((s) => [s.key, s.value]), one.funnels[0].stages.map((s) => [s.key, s.value]));
  const draft = set("5", { media_id: "none", steps: [end] }, []);
  assert.equal(draft.funnels.length, 1, "no reel yet, so no funnel per reel");
  assert.equal(draft.funnels[0].stages[0].value, null, "and no views of other reels");
  assert.deepEqual(together([one, two, draft]), together([one, two]), "a draft changes nothing");
  const any = set("4", { media_id: null }, []);
  assert.equal(together([one, any]).funnels[0].stages[0].value, 1700, "works on every post: all views once");
  assert.equal(together([dm]).comment, false);
}
console.log("✅ all automations together");

// The time filter
import { during, lastOf, PERIODS } from "../src/lib/funnel-shape";
{
  const days = lastDays(364, Date.parse("2026-12-25T12:00:00Z"));
  const ago = (n: number) => `${days[363 - n]}T12:00:00Z`;
  const e = (type: string, media_id: string, n: number, i: number) => ({ type, run_id: `${media_id}${n}${i}`, contact_id: "c", media_id, created_at: ago(n) });
  const list = [["r1", 0, 2], ["r1", 6, 3], ["r1", 7, 5], ["r2", 29, 7], ["r2", 30, 11], ["r1", 90, 13], ["r2", 91, 17], ["r2", 363, 19]].flatMap(([m, n, k]) => Array.from({ length: k as number }, (_, i) => e("keyword_matched", m as string, n as number, i)));
  list.push({ ...e("keyword_matched", "r1", 0, 9), created_at: "2020-01-01T00:00:00Z" });
  const perDay = (from: number) => days.map((_, i) => (i >= from ? 10 : null));
  // r1: older post, views written down for the last 10 days. r2: posted 20 days ago.
  const [all, r1, r2] = buildFunnels(a({}), list, { r1: 9000, r2: 400 }, [], days, { r1: perDay(354), r2: perDay(343) }, { r1: "2020-01-01", r2: days[343] });
  const at = (f: typeof all, key: string) => PERIODS.map((p) => during(f.stages, p.key).find((s) => s.key === key)!.value);
  assert.deepEqual(at(all, "start"), [5, 17, 41, 77]);
  assert.equal(during(all.stages, "").find((s) => s.key === "start")!.value, 78, "all time also has what is older than a year");
  assert.deepEqual(at(all, "start"), at(r1, "start").map((n, i) => n! + at(r2, "start")[i]!), "all reels = the reels added up");
  assert.deepEqual(at(r1, "views"), [70, null, null, null], "older post: only when every day is known");
  assert.deepEqual(at(r2, "views"), [70, 400, 400, 400], "posted in the period: all its views");
  assert.deepEqual(at(all, "views"), [140, null, null, null]);
  assert.deepEqual(lastOf([1, 2]), [null, null, null, null]);
  for (const f of all.daily.slice(1)) assert.deepEqual(at(all, f.key), PERIODS.map((p) => f.perDay.slice(-p.days).reduce<number>((x, y) => x + y!, 0)), "same as the chart");
  const dummy = exampleData(["a", "b", "c"].map(reel), { a: 30_800_000, b: 1_820_000, c: 1_380_000 }).automations[0].funnels;
  for (const p of PERIODS) {
    const [sum, ...each] = dummy.map((f) => during(f.stages, p.key).map((s) => s.value!));
    assert.deepEqual(sum, sum.map((_, i) => each.reduce((n, r) => n + r[i], 0)));
    sum.forEach((x, i) => assert.ok(!i || x < sum[i - 1]));
  }
}
console.log("✅ time filter: every period adds up and matches the chart");

// Views per day, from the totals written down every night
import { viewsPerDay } from "../src/lib/view-days";
{
  const days = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];
  const out = viewsPerDay([{ day: "2026-12-21", views: { a: 100, late: 3 } }, { day: "2026-12-22", views: { a: 150 } }, { day: "2026-12-24", views: { a: 161, b: 40 } }], { a: 170, b: 60, c: 9 }, { a: "2026-01-01", b: "2026-12-23", c: "2026-10-01" }, days);
  assert.deepEqual(out.a, [null, 50, 6, 5, 9]); // a missed night is shared out; today = now minus last night
  assert.deepEqual(out.b, [null, null, null, 40, 20]); // new post: from zero
  assert.deepEqual(out.c, [null, null, null, null, null]); // older post seen for the first time: unknown
  assert.deepEqual(viewsPerDay([], { a: 5 }, {}, days), {});
}
console.log("✅ views per day");
