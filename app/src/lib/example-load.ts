import "server-only";
import { cleanExample, exampleData, type ExampleSettings } from "./example";
import { listMedia, listViews, type IgMedia } from "./instagram";
import { newestRow, storeRow } from "./stored";
import { db } from "./supabase/admin";

const TYPE = "example_settings";

async function load(): Promise<ExampleSettings> {
  return cleanExample((await newestRow(db(), TYPE).catch(() => null))?.meta);
}

/** Returns an error text, or null when it worked. */
export const saveExample = (raw: unknown) => storeRow(db(), TYPE, cleanExample(raw));

export type ExampleReel = { id: string; title: string; image: string | null; views: number | null };

export async function loadExample() {
  const [settings, media, views] = await Promise.all([load(), listMedia(50).catch(() => [] as IgMedia[]), listViews(50).catch(() => null)]);
  const data = exampleData(media, views, settings);
  const reels: ExampleReel[] = media
    .map((m) => ({ id: m.id, title: (m.caption || "").trim().split("\n")[0].slice(0, 80) || "Reel", image: m.thumbnail_url || m.media_url || null, views: views?.[m.id] ?? null }))
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
  return { settings, data, reels };
}
