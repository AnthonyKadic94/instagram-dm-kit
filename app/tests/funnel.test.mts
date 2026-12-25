import assert from "node:assert/strict";
import { buildFunnels, funnelStages, rate, type FunnelEvent } from "../src/lib/funnel-shape";
import type { Automation, Step } from "../src/lib/types";

const step = (s: object) => s as Step;
const email = [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "next" }), step({ type: "follow_gate", text: "" }), step({ type: "ask_email", text: "" }), step({ type: "deliver", text: "", button_label: "Open" })];
const a = (o: object) => ({ trigger_type: "comment", match_mode: "exact", media_id: "r1,r2", steps: email, ...o }) as Automation;
assert.deepEqual(funnelStages(a({})).map((s) => s.key), ["start", "opened", "follow", "email", "link"]);
assert.deepEqual(funnelStages(a({ steps: [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "link" })] })).map((s) => s.key), ["start", "link"]);
assert.deepEqual(funnelStages(a({ steps: [step({ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "link" }), step({ type: "ask_email", text: "" })] })).map((s) => s.key), ["start", "link", "email"]);
assert.deepEqual(funnelStages(a({ trigger_type: "dm_keyword" })).map((s) => s.key), ["start", "follow", "email", "link"]);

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
