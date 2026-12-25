#!/usr/bin/env node
/**
 * For when Supabase or Vercel changed something and a step of setup.mjs fails. Claude repairs a copy of that one script, so the
 * app's own files stay as they were signed and the next version installs normally. See "When a step fails" in SETUP.md.
 *   node kit/repair.mjs start            makes the copy: .repair/setup.mjs
 *   node kit/repair.mjs show             what is different in the copy, and what to look at. Runs nothing
 *   node kit/repair.mjs run <step>       after the owner's yes: runs one step of setup.mjs with the copy
 *   node kit/repair.mjs report "<what>"  a text about the repair for the maker, without keys or personal details. Sends nothing
 * The signature check, the tests, the safety copy and the database files can't be repaired here, on purpose.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readRelease, sha256 } from "../src/lib/release.mjs";
import { risky } from "./migrate.mjs";
import { review } from "./review.mjs";
import { hide } from "./setup.mjs";

const ROOT = process.env.KIT_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, ".repair"), COPY = join(DIR, "setup.mjs"), START = join(DIR, "original.mjs");

/** The copy as it starts: it still uses the app's own safety copy and key storage, and its messages name the copy. */
export const asCopy = (text) => text
  .replace(/from "\.\/(migrate|private)\.mjs"/g, 'from "../kit/$1.mjs"')
  .replaceAll("node kit/setup.mjs", "node kit/repair.mjs run");

/** What a repair may never touch. Compared with the fingerprints of the version. @param {string} root */
export function protectedChanges(root) {
  const release = readRelease(root);
  if (!release) throw new Error("This copy has no version number (release.json is missing), so a repair can't be checked.");
  return Object.entries(release.files)
    .filter(([p]) => /^(kit|supabase)\//.test(p) || p === "src/lib/release.mjs")
    .filter(([p, hash]) => !existsSync(join(root, p)) || sha256(readFileSync(join(root, p))) !== hash).map(([p]) => p);
}

/** What a repair can't do. A fence against mistakes, not proof that the rest is safe: the owner still has to say yes. @param {string} old @param {string} now */
export function forbidden(old, now) {
  const all = (t, r) => (t.match(r) || []).join("\n");
  const lines = new Set(old.split("\n")), added = now.split("\n").filter((l) => !lines.has(l)).join("\n");
  const found = risky(added);
  // The safety copy is made inside migrate(), which has to come from the app's own files.
  for (const r of [/^import \{[^}]*\bmigrate\b[^}]*\} from "\.\.\/kit\/migrate\.mjs";$/gm, /\bmigrate\(c, MIGRATIONS\(\)\)/g, /^const MIGRATIONS = .*$/gm]) if (all(now, r) !== all(old, r)) { found.push("skips the safety copy of the database"); break; }
  if (/rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED|sslmode=(disable|no)/i.test(added) || !now.includes("supabase-ca.crt")) found.push("weakens the secure connection");
  if (/["'\s](rm|remove|delete)["']|\bdeleteUser\b|\bdeleteBucket\b/.test(added)) found.push("removes something online");
  if (/\beval\s*\(|new Function|\bcurl\b|\bwget\b/.test(added)) found.push("runs code from somewhere else");
  return [...new Set(found)];
}

const original = () => asCopy(readFileSync(join(ROOT, "kit", "setup.mjs"), "utf8"));
function check() {
  if (!existsSync(COPY)) throw new Error("There is no repair yet. Run: node kit/repair.mjs start");
  const changed = protectedChanges(ROOT);
  if (changed.length) throw new Error(`These files must stay as they were signed. Put them back first, and only change .repair/setup.mjs: ${changed.join(", ")}`);
  if (readFileSync(START, "utf8") !== original()) throw new Error("This repair was made for another version. Run: node kit/repair.mjs start");
  const copy = readFileSync(COPY, "utf8");
  const bad = forbidden(readFileSync(START, "utf8"), copy);
  if (bad.length) throw new Error(`This repair isn't allowed: it ${bad.join(", ")}. Find another way, or stop and tell the owner.`);
  return copy;
}
const diff = () => (spawnSync("diff", ["-u", ".repair/original.mjs", ".repair/setup.mjs"], { cwd: ROOT, encoding: "utf8" }).stdout || "").split("\n").slice(2).join("\n").trim() || "Compare .repair/original.mjs and .repair/setup.mjs by hand.";

const steps = {
  start() {
    const changed = protectedChanges(ROOT).filter((p) => p !== "kit/setup.mjs");
    if (changed.length) throw new Error(`These files aren't as they were signed. Put them back first: ${changed.join(", ")}`);
    rmSync(DIR, { recursive: true, force: true });
    mkdirSync(DIR);
    writeFileSync(START, original()); writeFileSync(COPY, original());
    console.log("OK    The copy is .repair/setup.mjs. Change only that file, and only the step that failed.\nNEXT  node kit/repair.mjs show");
  },
  show() {
    const copy = check(), old = readFileSync(START, "utf8");
    if (copy === old) return console.log("NOTE  The copy isn't changed yet.");
    const file = (t) => new Map([["kit/setup.mjs", Buffer.from(t)]]);
    const points = review(file(old), file(copy)).look.filter((l) => !l.startsWith("Changes "));
    console.log(`${diff()}\n\n${points.length ? `LOOK  Explain these to the owner:\n${points.map((p) => `  - ${p}`).join("\n")}` : "LOOK  Nothing special stands out."}`);
    console.log("NEXT  Tell the owner in simple words what failed and what you changed, and ask for a yes. After the yes, in an update: node kit/update.mjs --finish --repaired. During the setup: node kit/repair.mjs run <step>");
  },
  run(args) {
    check();
    process.exitCode = spawnSync(process.execPath, [COPY, ...args], { cwd: ROOT, stdio: "inherit" }).status ?? 1;
  },
  report([what = ""]) {
    check();
    const release = readRelease(ROOT);
    const text = hide(`Repair report\nVersion: ${release.name || release.version}\nComputer: ${process.platform}, Node.js ${process.versions.node}\nWhat happened: ${what || "(not filled in)"}\n\nWhat was changed in kit/setup.mjs:\n${readFileSync(COPY, "utf8") === readFileSync(START, "utf8") ? "nothing" : diff()}\n`, true).replaceAll(homedir(), "~");
    writeFileSync(join(DIR, "report.txt"), text);
    console.log(`${text}\nOK    Saved as .repair/report.txt. Nothing was sent.\nNEXT  Read it: no names, addresses or keys in it? Then show it to the owner, who decides if the maker gets it.`);
  },
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const step = steps[process.argv[2]];
    if (!step) throw new Error(`Use one of: ${Object.keys(steps).join(", ")}`);
    step(process.argv.slice(3));
  } catch (e) {
    console.log(`STOP  ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
