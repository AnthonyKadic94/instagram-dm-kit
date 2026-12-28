// Where new versions come from, and what is in them. Plain JavaScript, because the app (update.ts), the build
// (next.config.ts) and the updater on the owner's computer (kit/update.mjs) all use it.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { gunzipSync } from "node:zlib";

const RELEASES = "https://github.com/AnthonyKadic94/instagram-dm-kit/releases";
/** Files that tools on the owner's computer rewrite by themselves: a difference there means nothing. */
export const ICONS = ["src/app/icon.png", "src/app/apple-icon.png"];
const LOOSE = new Set(["package-lock.json", "tsconfig.json", "AGENTS.md", "release.json", ...ICONS]); // an own app icon stays, see ownIcons

const HIDDEN = new Set([".env.example", ".gitignore", ".vercelignore"]);

export const LATEST = `${RELEASES}/latest/download/version.json`;
/** @param {string} version */
export const bundleUrl = (version) => `${RELEASES}/download/v${version}/update-files.json.gz`;
/** @param {string | Buffer} data */
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/**
 * version is for comparing (date and time), name is what people see, such as "1.1". Versions before 1.1 have no name.
 * news = what is new, per version, newest first.
 * @typedef {{ title: string; text: string }} NewsItem
 * @typedef {{ version: string; name: string; sha256: string; database: string; news: { name: string; items: NewsItem[] }[]; important: boolean }} Manifest
 * @typedef {{ version: string; name?: string; database: string; files: Record<string, string> }} Release
 */

/** One line of plain text, not longer than it should be. @param {unknown} v @param {number} most */
const words = (v, most) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most) : "");
/** A few short points per version. @param {unknown} raw @returns {Manifest["news"]} */
const cleanNews = (raw) => (Array.isArray(raw) ? raw : []).slice(0, 20).map((n) => ({
  name: /^\d+\.\d+$/.test(n?.name) ? n.name : "",
  items: (Array.isArray(n?.items) ? n.items : []).slice(0, 8).map((/** @type {any} */ i) => ({ title: words(i?.title, 60), text: words(i?.text, 160) })).filter((/** @type {NewsItem} */ i) => i.title),
})).filter((n) => n.name && n.items.length);

/** The description of the newest version. @param {any} m @returns {Manifest} */
export function openManifest(m) {
  if (!/^\d{4}\.\d\d\.\d\d-\d{4}$/.test(m?.version) || !/^[a-f0-9]{64}$/.test(m.sha256)) throw new Error("The update isn't readable.");
  return { version: m.version, name: /^\d+\.\d+$/.test(m.name) ? m.name : "", sha256: m.sha256, database: String(m.database), news: cleanNews(m.news), important: m.important === true };
}

/** What is new for someone who has this version: also what came in the versions they skipped. @param {Manifest} manifest @param {string} [mine] */
export const newsSince = (manifest, mine) => versionsSince(manifest, mine).flatMap((n) => n.items);
/** The same, per version. @param {Manifest} manifest @param {string} [mine] */
export const versionsSince = (manifest, mine) => manifest.news.filter((n) => Number(n.name) > Number(mine || 0));

/** The files of a version: path -> contents. @param {Buffer} data @param {Manifest} manifest @returns {Map<string, Buffer>} */
export function openBundle(data, manifest) {
  if (sha256(data) !== manifest.sha256) throw new Error("The download was damaged. Try again.");
  const files = new Map(Object.entries(JSON.parse(gunzipSync(data).toString("utf8"))).map(([p, b]) => [p, Buffer.from(String(b), "base64")]));
  for (const p of files.keys()) if (p.startsWith("/") || p.includes("\\") || p.split("/").some((x) => x === ".." || x === "")) throw new Error("The update isn't readable.");
  // Hidden files can make a computer do things by themselves (.git, .claude, .npmrc) or hold the owner's keys (.env.local).
  for (const p of files.keys()) if (p.split("/").some((x) => x.startsWith(".")) && !HIDDEN.has(p)) throw new Error(`The update has a file that doesn't belong there: ${p}`);
  return files;
}

/** @param {string} root @returns {Release | null} null in the folder where the maker works */
export function readRelease(root) {
  const f = join(root, "release.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}

/** The app icons the owner replaced with their own. An update leaves these alone. @param {string} root @param {Release} release */
export const ownIcons = (root, release) => ICONS.filter((p) => existsSync(join(root, p)) && sha256(readFileSync(join(root, p))) !== release.files[p]);

/** @param {string} dir @returns {string[]} */
const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.name === ".DS_Store" ? [] : d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)])) : []);

/**
 * What the owner changed in this copy since the version it came from. An update would overwrite these.
 * @param {string} root @param {Release} release @param {(path: string) => boolean} [only]
 */
export function changedFiles(root, release, only = () => true) {
  const known = Object.entries(release.files).filter(([p]) => !LOOSE.has(p) && only(p));
  const changed = known.filter(([p, hash]) => !existsSync(join(root, p)) || sha256(readFileSync(join(root, p))) !== hash).map(([p]) => p);
  const added = walk(join(root, "src")).map((f) => f.slice(root.length + 1).split(sep).join("/")).filter((p) => !(p in release.files));
  return [...changed, ...added];
}
/** What can be compared online: tests and setup aren't uploaded, and Vercel changes vercel.json while building. @param {string} p */
export const online = (p) => p.startsWith("src/") || p.startsWith("public/") || ["package.json", "next.config.ts"].includes(p);
