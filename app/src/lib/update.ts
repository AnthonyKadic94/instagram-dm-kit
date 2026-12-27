import "server-only";
import { withAccount } from "./account-scope";
import { newestRow, storeRow } from "./stored";
import { db } from "./supabase/admin";
import { LATEST, newsSince, openManifest, type NewsItem } from "./release.mjs";

/**
 * Updates. The app only looks whether there is a newer version on GitHub and says so. It can't install anything: that would let
 * whoever controls the download page change every app from a distance. The owner asks Claude, which checks the new version first
 * (kit/update.mjs). "Not now" is a row in `events`.
 */
export const SETTINGS = "update_settings"; // { later: version that got "Not now" }
const FIRST = "001_init.sql"; // every app has this one
// Filled in by next.config.ts while building. No version = running from the folder where the maker works.
const here = () => ({ version: process.env.APP_VERSION || "", name: process.env.APP_VERSION_NAME || "", changed: process.env.APP_CHANGED === "1", migrations: (process.env.APP_MIGRATIONS || "").split(",").filter((m) => m && m !== FIRST) });

export type UpdateStatus = {
  version: string;
  latest: string;
  /** What people see: "1.1". */
  name: string;
  latestName: string;
  /** What is new since the version you have. */
  news: NewsItem[];
  available: boolean;
  /** The maker marked this version as an important security fix. */
  important: boolean;
  /** The owner changed the code: Claude has to combine the two. */
  changed: boolean;
  later: boolean;
  /** The app is newer than its database. */
  databaseBehind: boolean;
};

export async function saveLater(version: string) {
  const problem = await withAccount(1, () => storeRow(db(), SETTINGS, { later: version })); // the app is one, whatever account is chosen
  if (problem) throw new Error(problem);
}

/** Remembered for half an hour. */
async function latest() {
  const r = await fetch(LATEST, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(10_000) } as RequestInit);
  if (!r.ok) throw new Error(`The newest version couldn't be looked up (${r.status}).`);
  return openManifest(await r.json());
}

/** Are there database changes this version needs, but that were never made? (kit/setup.mjs migrate writes them down.) */
async function databaseBehind(): Promise<boolean> {
  const { migrations } = here();
  if (!migrations.length) return false;
  const { data, error } = await db().from("app_migrations").select("name");
  if (error) return ["42P01", "PGRST205"].includes(error.code); // no such table = never made; anything else says nothing
  const done = new Set((data || []).map((r) => r.name as string));
  return migrations.some((m) => !done.has(m));
}

/** Null in the folder where the maker works. An unreachable GitHub just means: nothing new. */
export async function updateStatus(): Promise<UpdateStatus | null> {
  const { version, name, changed } = here();
  if (!version) return null;
  const [m, saved, behind] = await Promise.all([latest().catch(() => null), withAccount(1, () => newestRow<{ later?: string }>(db(), SETTINGS)), databaseBehind().catch(() => false)]);
  // The maker's own app gets a version before it is published: the same number is the same version.
  const available = !!m && m.version > version && !(name && m.name === name);
  return {
    version,
    latest: m?.version || "",
    name: name || version,
    latestName: m?.name || m?.version || "",
    news: m ? newsSince(m, name) : [],
    available,
    important: available && m.important,
    changed,
    later: available && saved?.meta.later === m.version,
    databaseBehind: behind,
  };
}
