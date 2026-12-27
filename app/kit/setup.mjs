#!/usr/bin/env node
/**
 * Does the technical setup. Claude runs this; see SETUP.md.
 * Passwords and secrets are typed into a page on this computer and are never printed.
 *
 *   node kit/setup.mjs install    everything until the app is online: the four steps below, one after another
 *   node kit/setup.mjs start      is everything installed and logged in?
 *   node kit/setup.mjs database   hosting project + free database in Frankfurt
 *   node kit/setup.mjs you        opens a page: email and password
 *   node kit/setup.mjs publish    puts the app online
 *   node kit/setup.mjs copy-code  puts the webhook verify token on the clipboard
 *   node kit/setup.mjs secret --app-id 123 --config-id 456   opens a page: app secret
 *   node kit/setup.mjs migrate    brings the database to this version, after a safety copy
 *   node kit/setup.mjs deploy     puts the version in this folder online
 *   node kit/setup.mjs two-step-off        for a lost phone
 *   node kit/setup.mjs check      tests every part
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { closeSignups, migrate } from "./migrate.mjs";
import { hideEnv, privateDir } from "./private.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV = join(ROOT, ".env.local");
const FIELDS = ["comments", "messages", "messaging_postbacks", "messaging_referral"];
const SECRET = ["CRON_SECRET", "IG_VERIFY_TOKEN", "IG_APP_SECRET"];
const OURS = ["APP_URL", "OWNER_EMAIL", "IG_USERNAME", "PRIVACY_CONTROLLER", "PRIVACY_CONTACT_EMAIL", "PRIVACY_ADDRESS", "META_GRAPH_VERSION", "NEXT_PUBLIC_TIMEZONE", "IG_APP_ID", "IG_CONFIG_ID", ...SECRET];
const win = process.platform === "win32";

const ok = (t) => console.log("OK    " + t);
let whole = false; // "install" runs all steps, so the hints in between point back to that one command
const next = (t) => whole || console.log("NEXT  " + t);
function stop(problem, todo) {
  console.log("STOP  " + problem);
  if (todo) console.log("NEXT  " + (whole ? todo.replace(/setup\.mjs (start|database|you|publish)\b/g, "setup.mjs install") : todo));
  process.exit(1);
}

// ------------------------------------------------------------------ saved values (.env.local, never uploaded)

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length > 1) v = v.slice(1, -1).replace(/\\n/g, "").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    else v = v.replace(/(^|\s+)#.*$/, ""); // the explanation behind a value isn't part of it
    out[m[1]] = v;
  }
  return out;
}
const readEnv = () => (existsSync(ENV) ? parseEnv(readFileSync(ENV, "utf8")) : {});
function saveEnv(patch) {
  const all = { ...readEnv(), ...patch };
  const quote = (v) => `"${String(v).replace(/[\r\n]+/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  writeFileSync(ENV, Object.entries(all).filter(([, v]) => v).map(([k, v]) => `${k}=${quote(v)}`).join("\n") + "\n", { mode: 0o600 });
  if (!win) chmodSync(ENV, 0o600);
  hideEnv(ROOT);
  return all;
}
const need = (e, names, todo) => names.every((n) => e[n]) || stop("An earlier step isn't finished.", todo);

// ------------------------------------------------------------------ Vercel

/** A fixed version that was tested with this app, not whatever is newest today. */
const VERCEL = "vercel@69.8.0";
function vercel(args, input) {
  const cmd = process.env.KIT_VERCEL ? [process.env.KIT_VERCEL] : ["npx", "-y", VERCEL];
  const r = spawnSync(cmd[0], [...cmd.slice(1), ...args], { cwd: ROOT, encoding: "utf8", input: input ?? "", shell: win, maxBuffer: 1 << 26 });
  return { ok: r.status === 0, out: `${r.stdout || ""}\n${r.stderr || ""}` };
}
/** The end of a command's output, with anything that looks like a secret hidden. */
export const tail = (out) => hide(out.trim().split("\n").slice(-12).join("\n"));
/** Hides keys. With `personal` also names, addresses and everything else in the settings. @param {string} t */
export function hide(t, personal = false) {
  const values = Object.entries(readEnv()).filter(([k, v]) => (personal ? k !== "META_GRAPH_VERSION" && v.length > 2 : /SECRET|TOKEN|KEY|POSTGRES/.test(k) && v.length > 7)).map(([, v]) => v);
  for (const v of values.sort((a, b) => b.length - a.length)) t = t.split(v).join("[hidden]"); // the longest first: one can be part of another
  if (personal) t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+|[\w.-]+\.(vercel\.app|supabase\.co)\b/g, "[hidden]");
  return t.replace(/postgres(ql)?:\/\/\S+/g, "[hidden]").replace(/\b(EAA|sb_secret_)[\w-]+/g, "[hidden]");
}
function uploadSettings(names) {
  const e = readEnv();
  for (const n of names) {
    if (!e[n]) continue;
    const r = vercel(["env", "add", n, "--environment", "production", "--force", "--yes", SECRET.includes(n) ? "--sensitive" : "--no-sensitive"], e[n]);
    if (!r.ok) stop(`Saving the setting ${n} at Vercel failed:\n${tail(r.out)}`, "Fix the cause and run the same command again.");
  }
}
function deploy() {
  if (process.env.KIT_NO_DEPLOY) return;
  const r = vercel(["deploy", "--prod", "--yes"]);
  if (!r.ok) stop(`Putting the app online failed:\n${tail(r.out)}`, "Fix the cause and run the same command again.");
  return r.out.match(/Production(?: URL)?:\s*(https:\/\/[a-z0-9.-]+)/i)?.[1];
}

// ------------------------------------------------------------------ a private page on this computer

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui;background:#f3f4f0;color:#141517;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box}main{background:#fff;border-radius:28px;padding:32px;max-width:440px;width:100%;box-sizing:border-box}h1{font-size:26px;margin:0 0 8px}p{color:#5c5f66;margin:0 0 16px}label{display:block;font-weight:600;margin-top:16px}small{display:block;color:#5c5f66;font-weight:400}input{width:100%;box-sizing:border-box;font:inherit;padding:12px 16px;border:1px solid #d9dadd;border-radius:16px;margin-top:6px}button{font:inherit;font-weight:600;background:#141517;color:#fff;border:0;border-radius:99px;padding:14px;width:100%;margin-top:24px;cursor:pointer}.err{background:#fde8e6;color:#b3261e;border-radius:16px;padding:12px 16px}</style><main>${body}</main></html>`;

function openPage(url) {
  if (process.env.KIT_NO_OPEN) return;
  const [cmd, args] = win ? ["cmd", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

/** Opens a form in the browser and waits. `save` returns an error text, or nothing when all is well. */
export function askInBrowser({ title, intro, fields, save }) {
  return new Promise((done) => {
    const path = "/" + randomBytes(16).toString("hex");
    const form = (values = {}, error) =>
      page(title, `<h1>${esc(title)}</h1><p>${esc(intro)}</p>${error ? `<div class="err">${esc(error)}</div>` : ""}<form method="post" autocomplete="off">${fields
        .map((f) => `<label>${esc(f.label)}${f.hint ? `<small>${esc(f.hint)}</small>` : ""}<input name="${f.name}" type="${f.type || "text"}" ${f.optional ? "" : "required"} ${f.min ? `minlength="${f.min}"` : ""} value="${f.type === "password" ? "" : esc(values[f.name])}"></label>`)
        .join("")}<button>Save</button></form>`);
    const server = createServer(async (req, res) => {
      const host = `127.0.0.1:${server.address().port}`;
      const send = (code, html) => res.writeHead(code, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "same-origin", Connection: "close" }).end(html);
      // Only this page, on this computer, may send the form.
      if (req.headers.host !== host || req.url !== path) return send(404, "Not found");
      if (req.method !== "POST") return send(200, form());
      if (req.headers.origin && req.headers.origin !== `http://${host}`) return send(403, "Not allowed");
      let raw = "";
      for await (const c of req) if ((raw += c).length > 20000) return send(413, "Too long");
      const values = Object.fromEntries([...new URLSearchParams(raw)].map(([k, v]) => [k, v.trim()]));
      let error;
      try {
        error = await save(values);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      if (error) return send(200, form(values, error));
      clearTimeout(timer);
      // Chrome keeps spare connections open, and close() would wait for those.
      res.on("close", () => {
        server.close(() => done());
        server.closeAllConnections();
      });
      send(200, page("Saved", "<h1>Saved ✓</h1><p>You can close this page and go back to Claude.</p>"));
    });
    const timer = setTimeout(() => stop("Nobody filled in the page within 20 minutes.", "Run the same command again."), 20 * 60_000);
    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${server.address().port}${path}`;
      console.log(`WAIT  A page has opened in the browser. The user fills it in personally: ${url}`);
      openPage(url);
    });
  });
}

// ------------------------------------------------------------------ database

async function sql(run) {
  const e = readEnv();
  const raw = e.POSTGRES_URL_NON_POOLING || e.POSTGRES_URL;
  // Without KIT_PROJECT, `database` would make a second, empty app.
  if (!raw) stop("The database address isn't on this computer.", e.KIT_PROJECT ? "Run: node kit/setup.mjs database" : "Follow step 5 of “The folder is gone” in SETUP.md. Don't run `setup.mjs database`: that makes a new, empty app.");
  const url = new URL(raw);
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  url.search = "";
  const { default: pg } = await import("pg");
  // Encrypted, and only with the real Supabase: it signs with its own certificate authority, which computers don't know.
  // Its public certificate is in supabase-ca.crt (valid until April 2031).
  const client = new pg.Client({ connectionString: url.toString(), ssl: local ? false : { ca: readFileSync(join(ROOT, "kit", "supabase-ca.crt"), "utf8") } });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

const MIGRATIONS = () => ({ migrations: join(ROOT, "supabase", "migrations"), copies: join(privateDir(ROOT), "safety-copies") });

// ------------------------------------------------------------------ steps

const steps = {
  /** From nothing to an app that is online. Can be run again: it skips what is done. */
  async install() {
    whole = true;
    if (!existsSync(join(ROOT, "node_modules", "pg"))) {
      console.log("Installing the app's parts…");
      const r = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: ROOT, encoding: "utf8", shell: win, maxBuffer: 1 << 26 });
      if (r.status !== 0) stop(`Installing the app's parts failed:\n${tail(`${r.stdout || ""}\n${r.stderr || ""}`)}`, "Fix the cause and run: node kit/setup.mjs install");
    }
    steps.start();
    await steps.database();
    if (readEnv().OWNER_EMAIL) {
      await sql(closeSignups); // also when an earlier try stopped right before this
      ok("The login exists already");
    } else await steps.you();
    await steps.publish();
    whole = false;
    openPage(`${readEnv().APP_URL}/login`);
    ok("The login page of the app has opened in the browser");
    next("The user logs in and looks around. Then SETUP.md, Part 2");
  },

  start() {
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (major < 20 || (major === 20 && minor < 9)) stop(`Node.js ${process.versions.node} is too old.`, "Mac: run bash kit/install-node.sh. Windows: winget install --id OpenJS.NodeJS.LTS -e");
    ok(`Node.js ${process.versions.node}`);
    if (!existsSync(join(ROOT, "node_modules", "pg"))) stop("The app's parts aren't installed yet.", "Run: npm ci");
    ok("App parts installed");
    if (!vercel(["whoami"]).ok) stop("Not logged in to Vercel.", `Run: npx -y ${VERCEL} login   (it opens the browser; the user logs in or signs up)`);
    ok("Logged in to Vercel");
    next("node kit/setup.mjs database");
  },

  async database() {
    let e = readEnv();
    if (!e.KIT_PROJECT) {
      const name = `ig-dm-${randomBytes(4).toString("hex")}`;
      const made = vercel(["project", "add", name]);
      if (!made.ok) stop(`Creating the project failed:\n${tail(made.out)}`, "Run: node kit/setup.mjs start");
      e = saveEnv({ KIT_PROJECT: name, APP_URL: `https://${name}.vercel.app` });
    }
    const linked = vercel(["link", "--yes", "--project", e.KIT_PROJECT]);
    if (!linked.ok) stop(`Linking the project failed:\n${tail(linked.out)}`);
    ok(`Vercel project ${e.KIT_PROJECT}`);

    if (!e.SUPABASE_SECRET_KEY) {
      const pull = () => {
        const file = ".env.kit-pull";
        const r = vercel(["env", "pull", file, "--environment", "development", "--yes"]);
        const got = existsSync(join(ROOT, file)) ? parseEnv(readFileSync(join(ROOT, file), "utf8")) : {};
        rmSync(join(ROOT, file), { force: true });
        return { r, got: Object.fromEntries(Object.entries(got).filter(([k]) => /SUPABASE|POSTGRES/.test(k))) };
      };
      let { got } = pull(); // an earlier attempt may have made the database already
      if (!got.SUPABASE_SECRET_KEY) {
        const add = ["integration", "add", "supabase", "--name", `${e.KIT_PROJECT}-db`, "--billing-plan", "free", "--meta", "region=fra1", "--no-env-pull"];
        const r = vercel(add);
        if (!r.ok) stop(`The database wasn't created:\n${tail(r.out)}`, `If it asks to accept terms, the user does that personally, in their own terminal in this folder: npx -y ${VERCEL} ${add.join(" ")}   Then run: node kit/setup.mjs database`);
        ({ got } = pull());
      }
      if (!got.SUPABASE_SECRET_KEY || !got.NEXT_PUBLIC_SUPABASE_URL || !(got.POSTGRES_URL_NON_POOLING || got.POSTGRES_URL))
        stop("The database exists, but its keys can't be read yet.", "Wait a minute and run: node kit/setup.mjs database");
      saveEnv(got);
    }
    ok("Free database in Frankfurt (EU)");
    await sql((c) => migrate(c, MIGRATIONS()));
    ok("Tables created, closed to the public");
    next("node kit/setup.mjs you");
  },

  async you() {
    need(readEnv(), ["SUPABASE_SECRET_KEY"], "Run: node kit/setup.mjs database");
    await askInBrowser({
      title: "Make your login",
      intro: "You log in to your own app with this. This page runs on your own computer: Claude can't see your password.",
      fields: [
        { name: "email", label: "Your email", type: "email" },
        { name: "password", label: "Choose a password", hint: "At least 10 characters. Save it in your password manager", type: "password", min: 10 },
      ],
      async save(v) {
        if (!/^\S+@\S+\.\S+$/.test(v.email || "")) return "That email address doesn't look right.";
        if ((v.password || "").length < 10) return "Use at least 10 characters for the password.";
        const e = readEnv();
        const { createClient } = await import("@supabase/supabase-js");
        const { admin } = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).auth;
        const email = v.email.toLowerCase();
        const made = await admin.createUser({ email, password: v.password, email_confirm: true });
        if (made.error) {
          // filled in a second time: set the new password
          const { data } = await admin.listUsers({ perPage: 1000 });
          const old = data?.users?.find((u) => u.email?.toLowerCase() === email);
          if (!old) return `Your login couldn't be created: ${made.error.message}`;
          const { error } = await admin.updateUserById(old.id, { password: v.password, email_confirm: true });
          if (error) return `Your password couldn't be saved: ${error.message}`;
        }
        saveEnv({
          OWNER_EMAIL: email, META_GRAPH_VERSION: "v27.0",
          NEXT_PUBLIC_TIMEZONE: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
          CRON_SECRET: e.CRON_SECRET || randomBytes(32).toString("hex"), IG_VERIFY_TOKEN: e.IG_VERIFY_TOKEN || randomBytes(24).toString("hex"),
        });
      },
    });
    await sql(closeSignups);
    ok("Login created. Nobody else can make an account");
    next("node kit/setup.mjs publish");
  },

  async publish() {
    let e = readEnv();
    need(e, ["OWNER_EMAIL", "CRON_SECRET", "IG_VERIFY_TOKEN"], "Run: node kit/setup.mjs you");
    uploadSettings(OURS);
    const url = deploy();
    if (url && url !== e.APP_URL) {
      e = saveEnv({ APP_URL: url });
      uploadSettings(["APP_URL"]);
      deploy();
    }
    ok(`Online: ${e.APP_URL}`);
    try {
      await sql(async (c) => {
        await c.query("create extension if not exists pg_cron; create extension if not exists pg_net;");
        const lit = (s) => `'${s.replace(/'/g, "''")}'`;
        const tick = `select net.http_get(url := ${lit(`${e.APP_URL}/api/cron`)}, headers := jsonb_build_object('Authorization', ${lit(`Bearer ${e.CRON_SECRET}`)}))`;
        await c.query("select cron.schedule('ig-dm-automation-tick', '* * * * *', $1)", [tick]);
        // The timer writes a line each minute; without this the free database slowly fills up.
        await c.query("select cron.schedule('ig-dm-automation-cleanup', '0 4 * * *', $1)", ["delete from cron.job_run_details where end_time < now() - interval '7 days'"]);
      });
      ok("Retries and delays run every minute");
    } catch {
      console.log("NOTE  The every-minute timer couldn't be switched on. The app works, but delays and retries only run once a day.");
    }
    console.log(`\nAddresses for Meta:\n  App domain         ${new URL(e.APP_URL).host}\n  Privacy policy     ${e.APP_URL}/privacy\n  Data deletion      ${e.APP_URL}/api/meta/data-deletion\n  Webhook callback   ${e.APP_URL}/api/webhook\n  Login redirect     ${e.APP_URL}/api/meta/callback\n`);
    next("The Meta part in SETUP.md");
  },

  "copy-code"() {
    const e = readEnv();
    need(e, ["IG_VERIFY_TOKEN"], "Run: node kit/setup.mjs you");
    const [cmd, args] = win ? ["clip", []] : process.platform === "darwin" ? ["pbcopy", []] : ["xclip", ["-selection", "clipboard"]];
    if (spawnSync(cmd, args, { input: e.IG_VERIFY_TOKEN }).status !== 0) stop("The code couldn't be copied.", "The user opens the file .env.local and copies the text between the quotes after IG_VERIFY_TOKEN=.");
    ok("The verify token is on the clipboard. The user clicks in “Verify token” and pastes it.");
  },

  async secret(args) {
    const get = (n) => args[args.indexOf(n) + 1];
    const appId = args.includes("--app-id") ? get("--app-id") : "";
    const configId = args.includes("--config-id") ? get("--config-id") : "";
    if (!/^\d{6,}$/.test(appId || "") || !/^\d{6,}$/.test(configId || "")) stop("The app ID or configuration ID is missing.", "Run: node kit/setup.mjs secret --app-id <number> --config-id <number>");
    need(readEnv(), ["KIT_PROJECT", "IG_VERIFY_TOKEN"], "Run: node kit/setup.mjs publish");
    await askInBrowser({
      title: "Your app secret",
      intro: "Paste the app secret from Meta (App settings → Basic → App secret → Show). It stays between your computer and your own app.",
      fields: [{ name: "secret", label: "App secret", hint: "32 letters and numbers", type: "password" }],
      async save({ secret }) {
        if (!/^[a-f0-9]{32}$/i.test(secret || "")) return "An app secret has exactly 32 letters and numbers. Copy it again.";
        const r = await fetch(`https://graph.facebook.com/v27.0/${appId}?fields=id`, { headers: { Authorization: `Bearer ${appId}|${secret}` } });
        if (!r.ok) return "Meta doesn't recognise this secret for your app. Copy it again from App settings → Basic.";
        saveEnv({ IG_APP_ID: appId, IG_CONFIG_ID: configId, IG_APP_SECRET: secret });
      },
    });
    uploadSettings(["IG_APP_ID", "IG_CONFIG_ID", "IG_APP_SECRET"]);
    deploy();
    ok("App secret checked and saved");
    next(`The user opens ${readEnv().APP_URL}/settings, logs in and clicks “Connect Instagram”.`);
  },

  /** The database changes of this version. A safety copy is made first. */
  async migrate() {
    if (hideEnv(ROOT)) ok("Your keys moved to a hidden folder on this computer, so they aren't copied to iCloud");
    const { did, copy } = await sql(async (c) => { const r = await migrate(c, MIGRATIONS()); await closeSignups(c); return r; });
    if (copy) ok(`Safety copy of the database: ${copy}`);
    ok(did.length ? `Database updated: ${did.join(", ")}` : "The database is up to date");
  },

  /** Puts the version in this folder online and looks if it answers. */
  async deploy() {
    const e = readEnv();
    need(e, ["APP_URL"], "Run: node kit/setup.mjs publish");
    deploy();
    if (!process.env.KIT_NO_DEPLOY && !(await fetch(`${e.APP_URL}/login`, { cache: "no-store" })).ok) stop("The app is online, but doesn't answer as it should.", "In Vercel, open the project → Deployments, and choose Instant Rollback on the version before this one.");
    ok(`Online: ${e.APP_URL}`);
  },

  /** For someone who lost the phone with the login codes. */
  async "two-step-off"() {
    const e = readEnv();
    need(e, ["SUPABASE_SECRET_KEY", "OWNER_EMAIL"], "Run: node kit/setup.mjs you");
    const { createClient } = await import("@supabase/supabase-js");
    const { admin } = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).auth;
    const { data, error } = await admin.listUsers({ perPage: 1000 });
    const user = data?.users?.find((u) => u.email?.toLowerCase() === e.OWNER_EMAIL.toLowerCase());
    if (error || !user) stop("Your login wasn't found.", "Check OWNER_EMAIL.");
    const list = await admin.mfa.listFactors({ userId: user.id });
    if (list.error) stop(list.error.message);
    for (const f of list.data.factors) {
      const r = await admin.mfa.deleteFactor({ id: f.id, userId: user.id });
      if (r.error) stop(r.error.message);
    }
    const { error: kept } = await createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).from("events").insert({ type: "two_step", meta: { on: false } });
    if (kept) stop(kept.message, "Run the same command again.");
    ok("Two-step login is off within a minute. You can turn it on again in Settings.");
  },

  async check() {
    const e = readEnv();
    need(e, ["APP_URL", "IG_VERIFY_TOKEN"], "Run: node kit/setup.mjs publish");
    let bad = 0;
    const test = async (name, run, todo) => {
      let problem;
      try {
        problem = await run();
      } catch (err) {
        problem = tail(String(err?.message || err));
      }
      if (!problem) return ok(name);
      bad++;
      console.log(`FIX   ${name}: ${problem}`);
      next(todo);
    };
    const get = async (path, token) => {
      const r = await fetch(`https://graph.facebook.com/v27.0${path}`, { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j;
    };
    await test("Your app is online", async () => ((await fetch(`${e.APP_URL}/login`)).ok ? null : "it doesn't answer"), "Run: node kit/setup.mjs publish");
    await test("Your app answers Meta", async () => {
      const q = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": e.IG_VERIFY_TOKEN, "hub.challenge": "42" });
      return (await (await fetch(`${e.APP_URL}/api/webhook?${q}`)).text()) === "42" ? null : "it refuses the verify token";
    }, "Run: node kit/setup.mjs publish");
    await test("Webhook at Meta", async () => {
      if (!e.IG_APP_SECRET) return "the app secret isn't saved yet";
      const { data } = await get(`/${e.IG_APP_ID}/subscriptions`, `${e.IG_APP_ID}|${e.IG_APP_SECRET}`);
      const hook = data?.find((d) => d.object === "instagram");
      if (!hook) return "not set up yet";
      if (hook.callback_url !== `${e.APP_URL}/api/webhook`) return "it points to another address";
      const missing = FIELDS.filter((f) => !hook.fields?.some((x) => (x.name || x) === f));
      return missing.length ? `not subscribed to ${missing.join(", ")}` : null;
    }, "SETUP.md, step M5 (webhook)");
    await test("Instagram connected", async () => {
      const { createClient } = await import("@supabase/supabase-js");
      const db = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
      const { data: first, error } = await db.from("settings").select("*").eq("id", 1).single();
      if (error || !first) return error?.message || "the database doesn't answer";
      // The first Instagram account was removed from the app: look at the one that is there now.
      const data = first.removed_at ? (await db.from("account_settings").select("access_token, ig_user_id").is("removed_at", null).order("id").limit(1)).data?.[0] || {} : first;
      if (!data.access_token) return "not yet";
      const perms = (await get("/me/permissions", data.access_token)).data.filter((p) => p.status === "granted").map((p) => p.permission);
      const missing = ["instagram_basic", "instagram_manage_comments", "instagram_manage_messages"].filter((p) => !perms.includes(p));
      if (missing.length) return `permission missing: ${missing.join(", ")}`;
      const subs = (await get(`/${data.ig_user_id}/subscribed_apps`, data.access_token)).data?.flatMap((d) => d.subscribed_fields || []) || [];
      return subs.includes("comments") && subs.includes("messages") ? null : "notifications for this account are off";
    }, `The user opens ${e.APP_URL}/settings and clicks “Connect Instagram”.`);
    if (bad) process.exit(1);
    if (existsSync(join(ROOT, "kit", "mcp.json"))) copyFileSync(join(ROOT, "kit", "mcp.json"), join(ROOT, ".mcp.json"));
    next("Everything is connected. Make the first automation and test it with a real comment (SETUP.md, part 4).");
  },
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const run = steps[process.argv[2]];
  if (!run) stop("Unknown step.", `Use one of: ${Object.keys(steps).join(", ")}`);
  try {
    await run(process.argv.slice(3));
  } catch (e) {
    stop(tail(String(e?.message || e)), "Fix the cause and run the same command again.");
  }
}
