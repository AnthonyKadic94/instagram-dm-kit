/* eslint-disable @typescript-eslint/no-explicit-any */
/* The "Connect Instagram" button: code → token → account saved → notifications on (fake DB, mocked Meta). */
import assert from "node:assert/strict";
import { tables } from "./fake-db";

for (const k of ["IG_APP_ID", "IG_CONFIG_ID", "IG_APP_SECRET"]) delete process.env[k];
process.env.APP_URL = "https://app.test/";
const { canConnect, finishConnect, loginUrl } = await import("../src/lib/connect");
assert.equal(canConnect(), false, "no button until the Meta app is set up");
Object.assign(process.env, { IG_APP_ID: "111", IG_CONFIG_ID: "222", IG_APP_SECRET: "shh" });
assert.equal(canConnect(), true);

const login = new URL(loginUrl("st"));
assert.equal(login.searchParams.get("redirect_uri"), "https://app.test/api/meta/callback");
assert.equal(login.searchParams.get("state"), "st");
assert.ok(!login.href.includes("shh"), "the secret never goes to the browser");

let calls: string[] = [], strict = false, accounts: any[] = [{ id: "BIZ", username: "mybiz" }];
globalThis.fetch = (async (input: any, init: any) => {
  const url = new URL(String(input));
  calls.push(url.pathname.replace(/^\/v[\d.]+/, ""));
  if (url.pathname.endsWith("/oauth/access_token")) {
    const b = new URLSearchParams(String(init.body));
    assert.equal(b.get("client_secret"), "shh");
    if (b.get("code") !== "good" || (strict && b.has("redirect_uri"))) return Response.json({ error: { message: "bad code" } }, { status: 400 });
    return Response.json({ access_token: "tok" });
  }
  if (url.pathname.endsWith("/assigned_instagram_accounts")) return Response.json({ data: accounts });
  if (url.pathname.endsWith("/BIZ/subscribed_apps")) return Response.json({ success: true });
  return Response.json({ error: { message: "unexpected " + url.pathname } }, { status: 400 });
}) as typeof fetch;
const reset = () => { calls = []; tables.settings = [{ id: 1, access_token: null, ig_user_id: null }]; };

for (strict of [false, true]) {
  reset();
  assert.deepEqual(await finishConnect("good"), { account: 1, username: "mybiz" });
  assert.equal(tables.settings[0].access_token, "tok");
  assert.equal(tables.settings[0].ig_user_id, "BIZ");
  assert.equal(calls.at(-1), "/BIZ/subscribed_apps", "notifications are switched on");
}
reset();
await assert.rejects(finishConnect("wrong"), /bad code/);
accounts = [];
await assert.rejects(finishConnect("good"), /no Instagram account/);
assert.equal(tables.settings[0].access_token, null, "nothing is saved when it fails");
// Saving one setting must not glue the explanations behind the others to their values.
{
  const { parseEnv } = await import("../kit/setup.mjs");
  assert.deepEqual(parseEnv('A=abc   # why\nB=            # still empty\nC="Red #1 fan"\nD=x#y\nE="a\\"b"'), { A: "abc", B: "", C: "Red #1 fan", D: "x#y", E: 'a"b' });
}

console.log("✅ all connect assertions passed");
