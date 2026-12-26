import assert from "node:assert/strict";
import { add, buildActivity, cleanMeasures, colorsFor, INBOX, MEASURES, NONE, shares, shortTitle, together, type ActivityEvent, type Measure } from "../src/lib/activity-shape";

const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
const auto = (id: string, media_id: string | null, o = {}) => ({ id, name: id.toUpperCase(), active: true, trigger_type: "comment", media_id, ...o }) as never;
const ev = (type: string, media_id: string | null, automation_id: string | null = null, day = days[1]): ActivityEvent => ({ type, media_id, automation_id, created_at: `${day}T10:00:00Z` });
const build = (events: ActivityEvent[], list: never[], archived: string[] = []) => buildActivity(events, list, new Set(archived), days, (w) => w.slice(0, 10), (id) => ({ title: id, image: null }));
const count = (list: ReturnType<typeof build>, id: string, m: Measure = "comments") => add(list.find((s) => s.id === id)?.reels.map((r) => add(r.perDay[m] ?? [])) ?? []);

const events = [
  ev("comment_received", "r1"), ev("comment_received", "r1", null, days[0]), ev("comment_received", "r2"), ev("comment_received", "x"), ev("comment_received", "old"),
  ev("comment_received", "r1", null, "2026-11-01"), ev("link_clicked", "r1", "a"),
  ev("keyword_matched", "r1", "a"), ev("keyword_matched", "old", "gone"), ev("keyword_matched", null, "dm"), ev("keyword_matched", "r2", null),
  ev("email_collected", "r1", "a"), ev("email_collected", null, "dm"),
];
const list = [auto("a", "r1, r2"), auto("gone", "y"), auto("dm", null, { trigger_type: "dm_keyword" })] as never[];
const s = build(events, list, ["gone"]);
assert.equal(count(s, "a"), 3, "comments go to the automation of their reel; too old ones are left out");
assert.equal(count(s, NONE), 0, "a reel without automation isn't counted");
assert.equal(s.some((x) => x.reels.some((r) => r.id === "x")), false);
assert.equal(count(s, "gone"), 1, "a reel only an archived automation answered");
assert.equal(count(s, "a", "matches"), 2, "a match of a deleted automation goes to the automation of its reel");
assert.equal(s.find((x) => x.id === "dm")!.reels[0].id, INBOX);
for (const m of MEASURES) {
  const inside = events.filter((e) => e.type === m.type && days.includes(e.created_at.slice(0, 10)) && !(m.key === "comments" && e.media_id === "x")).length;
  assert.equal(add(s.map((x) => count(s, x.id, m.key))), inside, `${m.key}: the parts add up to the total`);
}
assert.equal(count(build(events, [...list, auto("any", null)] as never[], ["gone"]), "any"), 1, "an any-post automation gets the rest");
assert.equal(count(build(events, [auto("off", "r1", { active: false }), auto("a", "r1")] as never[]), "a"), 2, "the live one goes first");

{ // only the days an automation was running on the reel
  const each = (reel: string) => days.map((d) => ev("comment_received", reel, null, d));
  const on = (o: object, more: ActivityEvent[] = [], archived: string[] = []) => build([...each("r1"), ...more], [auto("a", "r1", o)] as never[], archived).flatMap((x) => x.reels.flatMap((r) => r.perDay.comments ?? []));
  assert.deepEqual(on({ created_at: "2026-12-02T08:00:00Z" }), [0, 1, 1], "since it was made");
  assert.deepEqual(on({ created_at: "2026-12-03T08:00:00Z" }, [ev("keyword_matched", "r1", "a")]), [0, 1, 1], "or since its first answer");
  assert.deepEqual(on({ created_at: "2026-01-01T08:00:00Z" }), [1, 1, 1]);
  assert.deepEqual(on({ active: false }), [], "never answered and off");
  assert.deepEqual(on({ active: false }, [ev("keyword_matched", "r1", "a", days[0]), ev("keyword_matched", "r1", "a")]), [1, 1, 0], "off: until its last answer");
  assert.deepEqual(on({}, [ev("keyword_matched", "r1", "a")], ["a"]), [0, 1, 0], "archived: the same");
}

for (const v of [[1, 1, 1], [615, 413, 256, 224, 162, 454], [1], [0, 5], [1, 1, 1, 1, 1, 1, 1]]) assert.equal(add(shares(v)), 100);
assert.deepEqual(shares([0, 0]), [0, 0]);
assert.deepEqual(together([[1, 2], [3, 4]], 2), [4, 6]);

// After the first message: once per conversation. Matches and comments all count.
const twice = [1, 2].flatMap(() => ["opened", "email_collected", "link_clicked", "keyword_matched"].map((type) => ({ ...ev(type, "r1", "a"), run_id: "run1" })));
const once = build([...twice, { ...ev("opened", "r1", "a"), run_id: "run2" }], list);
assert.deepEqual((["taps", "emails", "clicks", "matches"] as const).map((m) => count(once, "a", m)), [2, 1, 1, 2]);

// Views come per reel; days nobody knows stay unknown, also when added up.
const seen = buildActivity([], list, new Set(), days, (w) => w, (id) => ({ title: id, image: null }), { r1: [null, 5, 7], r2: [null, null, 3], x: [null, 1, 0], y: [null, null, null] });
assert.deepEqual([count(seen, "a", "views"), count(seen, NONE, "views")], [15, 0]);
assert.equal(seen.length, 1, "only reels with an automation");
assert.deepEqual(together(seen.flatMap((x) => x.reels.map((r) => r.perDay.views!)), 3), [null, 5, 10]);

assert.deepEqual(cleanMeasures(["emails", "views", "nonsense"]), ["views", "emails"]);
for (const bad of [null, [], "views", ["x"]]) assert.deepEqual(cleanMeasures(bad), ["comments", "matches", "emails"]);

const ids = ["1", "2", "3", "4", "5", "6", "7"];
assert.deepEqual([...colorsFor(ids)], [["1", 0], ["2", 1], ["3", 2], ["4", 3], ["5", 4]]);
const some = colorsFor(ids, (id) => id !== "2" && id !== "6");
assert.equal(some.get("3"), 2, "the ones that stay keep their colour");
assert.equal(some.get("7"), 1, "a free colour goes to the next one");

assert.equal(shortTitle("\n  One two three four five six seven, eight\nnine", "Reel"), "One two three four five six seven…");
assert.equal(shortTitle("Short one!", "Reel"), "Short one!");
assert.equal(shortTitle(undefined, "Reel"), "Reel");
console.log("✅ activity: all checks passed");
