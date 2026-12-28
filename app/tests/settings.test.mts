/* Settings: every topic saves only what is in it, and the password only changes for who knows the one it has now. */
import assert from "node:assert/strict";
import { tables } from "./fake-db";
import { login } from "./signed-in";
import { withAccount } from "../src/lib/account-scope";
import { ownerDetails } from "../src/lib/details";
import { savedWait } from "../src/lib/wait";
import { db } from "./fake-db";

const { saveSettings } = await import("../src/app/(dashboard)/actions");
const { changePassword } = await import("../src/app/(dashboard)/settings/password-actions");

// ---- 1. One topic at a time
const save = async (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  const went = await withAccount(1, () => saveSettings(f)).then(() => "", (e: { digest?: string }) => e.digest || String(e));
  assert.match(went, /\/settings\?saved=1/, went);
};
const now = () => tables.settings.find((r) => r.id === 1)!;
tables.settings = [{ id: 1, email_from: "Me <me@example.com>", email_reply_to: "me@example.com", retention_days: 365, global_pause: true }];
tables.automations = []; tables.events = [];

await save({ details_name: "My Business", details_email: "hi@example.com", details_address: "Street 1", email_from: "Me <new@example.com>", email_reply_to: "" });
assert.deepEqual([now().email_from, now().email_reply_to, now().retention_days, now().global_pause], ["Me <new@example.com>", null, 365, true], "saving the emails leaves the pause and the old contacts alone");
await save({ wait_hours: "1" });
assert.deepEqual([now().global_pause, now().email_from, now().retention_days], [false, "Me <new@example.com>", 365], "a pause that is switched off isn't sent by the browser");
await save({ wait_hours: "2", global_pause: "on" });
await save({ retention_days: "90" });
assert.deepEqual([now().global_pause, now().retention_days, now().email_from], [true, 90, "Me <new@example.com>"]);
await withAccount(1, async () => {
  assert.equal((await ownerDetails(db() as never)).name, "My Business", "the other topics don't empty your details");
  assert.equal(await savedWait(db() as never), 2);
});

for (const [odd, days] of [["-5", 30], ["0", 30], ["abc", 730], ["99999", 3650]] as const) { await save({ retention_days: odd }); assert.equal(now().retention_days, days, "never a number that deletes everybody"); }

// ---- 2. The password
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test"; process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public";
const RIGHT = "the-old-password", NEXT = "a-new-password";
let tries = 0, status = 400;
globalThis.fetch = (async (u: unknown, i: RequestInit = {}) => {
  const url = String(u);
  if (url.includes("/logout")) return new Response(null, { status: 204 });
  assert.match(url, /\/auth\/v1\/token\?grant_type=password/);
  tries++;
  const { email, password } = JSON.parse(String(i.body));
  assert.equal(email, "owner@example.com");
  if (password !== RIGHT) return Response.json({ code: status, error_code: status === 429 ? "over_request_rate_limit" : "invalid_credentials", msg: "no" }, { status });
  return Response.json({ access_token: "e30.e30.x", token_type: "bearer", expires_in: 3600, refresh_token: "r", user: { id: "u", email } });
}) as typeof fetch;
const did: unknown[] = [];
let refuses: object | null = null;
login.auth = { getClaims: async () => ({ data: { claims: { session_id: "this-device" } } }), updateUser: async (x: unknown) => { did.push(x); return { error: refuses }; }, signOut: async (x: unknown) => { did.push(x); return { error: null }; } };

for (const [a, b, says] of [["", NEXT, /you have now/], [RIGHT, "short", /at least 10/], [RIGHT, "x".repeat(73), /at most 72/], [RIGHT, RIGHT, /the same/]] as const) assert.match((await changePassword(a, b))!, says);
assert.equal(tries, 0, "nothing is asked for something that can't be right");
assert.match((await changePassword("wrong-password", NEXT))!, /isn't the password you have now/);
status = 429; assert.match((await changePassword("wrong-password", NEXT))!, /Too many tries/);
assert.deepEqual(did, [], "without the right password nothing changes");
assert.equal(await changePassword(RIGHT, NEXT), null);
assert.deepEqual(did, [{ password: NEXT, current_password: RIGHT }, { scope: "others" }], "changed, and the other devices are logged out");
const { loginRules, isEnded } = await import("../src/lib/two-step");
const rules = await loginRules(), sec = Math.floor(Date.now() / 1000);
assert.equal(isEnded(rules, { session_id: "stolen", iat: sec - 60 }), true, "a login from before the change ends right away, not after an hour");
assert.equal(isEnded(rules, { session_id: "stolen" }), true);
assert.equal(isEnded(rules, { session_id: "this-device", iat: sec - 60 }), false, "the device that changed it stays logged in");
assert.equal(isEnded(rules, { session_id: "later", iat: sec + 1 }), false, "logging in again works");
assert.equal(isEnded({ twoStep: false, since: 0, keep: "" }, { session_id: "x", iat: 1 }), false, "never changed: nobody is logged out");
refuses = { code: "weak_password", message: "x" }; did.length = 0;
assert.match((await changePassword(RIGHT, NEXT))!, /too easy/);
assert.equal(did.length, 1, "not changed: nobody is logged out");

console.log("✅ settings save per topic, and the password is safe");
