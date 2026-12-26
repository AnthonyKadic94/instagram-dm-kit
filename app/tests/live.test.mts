// Turning on and saving: two live automations never answer the same keyword in the same place.
import assert from "node:assert/strict";
const { tables } = (await import("./fake-db")) as unknown as { tables: Record<string, { id: string; active: boolean }[]> };
const { saveAutomation, toggleAutomation, duplicateAutomation } = await import("../src/app/(dashboard)/actions");
const { otherTriggers } = await import("../src/lib/triggers");
const { db } = await import("../src/lib/supabase/admin");

for (const t of ["automations", "events", "settings"]) tables[t] ||= [];
const base = { trigger_type: "story_reply", also: [], stories: ["1"], keywords: ["Guide"], match_mode: "contains", media_id: null, public_reply_enabled: false, public_replies: [], steps: [{ type: "message", text: "Hi" }] };
const save = (id: string | null, more: object) => saveAutomation(id, JSON.stringify({ ...base, ...more }));
const row = (id?: string) => tables.automations.find((a) => a.id === id)!;

const first = await save(null, { name: "First", active: true });
assert.equal(first.error, undefined);
assert.deepEqual((await otherTriggers(db())).get(first.id!), { also: [], stories: ["1"] });

const second = await save(null, { name: "Second", active: false, keywords: ["GUIDE"] });
assert.equal(second.ok, true, "saving always works");
assert.match((await toggleAutomation(second.id!, true))!, /“GUIDE” already starts “First” on the same story/);
assert.equal(row(second.id).active, false);
assert.match((await save(second.id!, { name: "Second", active: true })).error!, /Can't go live yet\. “Guide” already starts “First”/);
assert.equal(row(second.id).active, false);
assert.equal((await save(second.id!, { name: "Second", active: true, stories: ["2"] })).error, undefined, "another story is fine");
assert.match((await save(second.id!, { name: "Second", active: true })).error!, /already starts “First”/, "a live one can't become a double either");
assert.deepEqual((await otherTriggers(db())).get(second.id!)!.stories, ["2"], "and nothing was changed");

assert.equal(await toggleAutomation(first.id!, false), null, "turning off always works");
assert.equal((await save(second.id!, { name: "Second", active: true })).error, undefined, "the other one is off now");
row(first.id).active = true; // two that were live together before this check existed
assert.equal((await save(second.id!, { name: "Second, new name", active: true })).error, undefined, "can still be changed");

await duplicateAutomation(first.id!);
const copy = tables.automations.at(-1)!;
assert.deepEqual([copy.active, (await otherTriggers(db())).get(copy.id)!.stories], [false, ["1"]], "a copy keeps its story, and starts off");
console.log("✅ no double keywords live");
