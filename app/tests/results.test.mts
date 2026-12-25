/* eslint-disable @typescript-eslint/no-explicit-any */
/* The results count everything, also with far more events than fit in one request (fake DB). */
import assert from "node:assert/strict";
import { db, tables } from "./fake-db";
import { newestRow, storeRow } from "../src/lib/stored";

globalThis.fetch = (async () => Response.json({ error: { message: "offline" } }, { status: 400 })) as typeof fetch;
const { loadFunnels } = await import("../src/lib/funnel");
const a = { id: "a", name: "A", active: true, trigger_type: "comment", media_id: "M", steps: [{ type: "opening_dm", text: "Hi", button_label: "Go", button_action: "link" }] };
tables.settings = [{ id: 1, access_token: "t", ig_user_id: "B" }];
for (const n of [0, 1, 999, 1000, 1001, 9000, 9001, 120_500]) {
  tables.events = Array.from({ length: n }, (_, id) => ({ id, type: "keyword_matched", media_id: "M", run_id: null, contact_id: `c${id}`, automation_id: "a", created_at: "2026-12-01T00:00:00Z" }));
  const all = (await loadFunnels([a as any])).automations[0].funnels[0];
  assert.equal(all.stages.find((s) => s.key === "start")!.value, n, `${n} events`);
}

// settings kept as rows: the newest counts, older ones go, other kinds stay
const store = db() as any;
tables.events = [{ id: 1, type: "other", meta: {}, created_at: "2026-01-01" }];
assert.equal(await newestRow(store, "x"), null);
for (const n of [1, 2, 3]) assert.equal(await storeRow(store, "x", { n }), null);
assert.deepEqual((await newestRow<{ n: number }>(store, "x"))!.meta, { n: 3 });
assert.deepEqual(tables.events.map((e) => e.type), ["other", "x"]);
console.log("✅ results and stored settings: all checks passed");
