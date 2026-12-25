import assert from "node:assert/strict";
import { askedWords, unanswered } from "../src/lib/caption";
import { archive, archivedIds, unarchive } from "../src/lib/archive";
import { tables } from "./fake-db";

const cases: [string, string[]][] = [
  ["Comment “Map please” and I will send you my list of places! 🗺️", ["Map please"]],
  ["📍PS: Leave a like and comment something kind + “Map please“ and I’ll DM you the list!", ["Map please"]],
  ["📍Say something about the video + “Map please” and I’ll DM you the list!", ["Map please"]],
  ["PS: We’re looking for new books. Pls give us your best tips, comment your favorite writers🤗", []],
  ["comment the word GUIDE below", ["GUIDE"]],
  ["Comment the word agent and I'll send it", ["agent"]],
  ["Comment AI to get the workflow", ["AI"]],
  ["Comment 'guide' for the link", ["guide"]],
  ["Comment below if you don't agree, it's fine", []],
  ["Comment “map” or “guide” and get “The Big Book”", ["map", "guide"]],
  ["Reel 1\n\nComment \"Agent\"!\nComment “AGENT” now", ["Agent"]],
  ["Comment BELOW what you think", []],
  ["COMMENT YOUR FAVOURITE CITY", []],
  ["I love the comments. He said “hello” to me", []],
  ["They say “never give up”", []],
  ["DM to receive my packing list for free", []],
  ["Reageer met “kaart” en ik stuur je de link", ["kaart"]],
  ["Comment below! My book “Travel” is out", []],
  ["", []],
];
for (const [text, want] of cases) assert.deepEqual(askedWords(text), want, text);
assert.deepEqual(askedWords(null), []);

const auto = (o: object) => ({ id: "a", name: "Map", active: true, keywords: ["map please"], match_mode: "exact" as const, media_id: "1,2", ...o });
const post = { id: "3", caption: "Comment “Map please” and I DM you" };
assert.equal(unanswered({ ...post, id: "2" }, [auto({})]), null, "answered here");
assert.deepEqual(unanswered(post, [auto({})]), { words: ["Map please"], helper: { id: "a", name: "Map" } }, "live elsewhere");
assert.equal(unanswered(post, [auto({ media_id: null })]), null, "any post");
assert.deepEqual(unanswered(post, [auto({ media_id: "3", active: false })]), { words: ["Map please"], helper: null }, "off");
assert.equal(unanswered(post, [auto({ media_id: "3", match_mode: "any", keywords: [] })]), null, "any text");
assert.ok(unanswered(post, [auto({ media_id: "3", keywords: ["guide"] })]), "other word");

tables.automations = [{ id: "x", active: true }, { id: "y", active: true }];
assert.equal(await archive("x"), null);
assert.equal(await archive("x"), null);
assert.equal(tables.automations.find((a) => a.id === "x")!.active, false, "archiving turns it off");
assert.equal(tables.automations.find((a) => a.id === "y")!.active, true);
assert.deepEqual([...(await archivedIds())], ["x"]);
assert.equal(tables.events.length, 1);
await unarchive("x");
assert.equal((await archivedIds()).size, 0);
assert.equal(tables.automations.find((a) => a.id === "x")!.active, false, "comes back off");
console.log("✅ captions and archive: all checks passed");
