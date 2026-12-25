// What is different in a new version, for whoever checks it before it is installed. A list of things to look at, not a verdict:
// it can't prove that a version is safe.
import { risky } from "./migrate.mjs";

const text = (b) => (b ? b.toString("utf8") : "");
const isText = (p) => !/\.(png|jpe?g|ico|pdf|woff2?)$/i.test(p);
const hosts = (t) => new Set([...t.matchAll(/(?:https?|wss?):\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()));
const AREAS = [
  [/^src\/lib\/release\.mjs$|^kit\/(update|review)\.mjs$/, "how updates are checked"],
  [/^src\/(proxy\.ts|lib\/auth\.ts|lib\/supabase\/|app\/login\/)/, "who can log in"],
  [/^src\/app\/api\//, "addresses the internet can reach"],
  [/^kit\/(setup|migrate|private|repair)\.mjs$|^kit\/.*\.sh$/, "what runs on this computer"],
  [/(^|\/)(CLAUDE|AGENTS|SETUP)\.md$|mcp\.json$|^mcp\//, "instructions and tools for Claude"],
  [/^(package(-lock)?\.json|next\.config\.ts|vercel\.json)$/, "building blocks and hosting"],
  [/^supabase\//, "the database"],
];
const DANGER = [
  [/\beval\s*\(|\bnew Function\s*\(/, "runs text as code"],
  [/child_process/, "starts other programs"],
  [/dangerouslySetInnerHTML|\.innerHTML\s*=/, "puts raw code in a page"],
  [/\bcurl\b|\bwget\b/, "downloads something"],
  [/SUPABASE_SECRET_KEY|IG_APP_SECRET|access_token|POSTGRES_URL/, "uses a secret key"],
  [/[A-Za-z0-9+/]{400,}/, "contains a long unreadable text"],
];

/** @param {Map<string, Buffer>} before @param {Map<string, Buffer>} after */
export function review(before, after) {
  const added = [...after.keys()].filter((p) => !before.has(p) && p !== "release.json"), removed = [...before.keys()].filter((p) => !after.has(p));
  const changed = [...after.keys()].filter((p) => before.has(p) && p !== "release.json" && !before.get(p).equals(after.get(p)));
  const look = [];
  const touched = [...added, ...changed];
  for (const [r, what] of AREAS) { const f = [...touched, ...removed].filter((p) => r.test(p)); if (f.length) look.push(`Changes ${what}: ${f.join(", ")}`); }
  const known = new Set([...before].filter(([p]) => isText(p)).flatMap(([, b]) => [...hosts(text(b))]));
  for (const p of touched.filter((p) => isText(p) && p !== "package-lock.json")) {
    const now = text(after.get(p)), old = text(before.get(p));
    for (const h of hosts(now)) if (!known.has(h)) look.push(`New internet address: ${h} (${p})`);
    for (const [r, what] of DANGER) if (r.test(now) && !r.test(old)) look.push(`New code that ${what}: ${p}`);
    if (p.startsWith("supabase/migrations/")) look.push(before.has(p) ? `An existing database file was changed: ${p}` : `New database change: ${p}${risky(now).length ? ` (careful: it ${risky(now).join(", ")})` : ""}`);
  }
  const packages = (b) => { try { return JSON.parse(text(b)).packages || {}; } catch { return {}; } };
  const was = packages(before.get("package-lock.json")), is = packages(after.get("package-lock.json"));
  for (const [p, v] of Object.entries(is)) {
    if (!p) continue;
    const name = p.replace(/^.*node_modules\//, "");
    if (!was[p]) look.push(`New building block: ${name} ${v.version}`);
    else if (was[p].version !== v.version) look.push(`Other version of a building block: ${name} ${was[p].version} → ${v.version}`);
    if (v.resolved && !v.resolved.startsWith("https://registry.npmjs.org/")) look.push(`A building block from another place than npm: ${name}`);
    if (v.hasInstallScript && !was[p]?.hasInstallScript) look.push(`A building block that runs something while installing: ${name}`);
  }
  return { added, removed, changed, look };
}
