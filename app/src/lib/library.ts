import "server-only";
import { randomUUID } from "node:crypto";
import { withAccount } from "./account-scope";
import { accounts, currentAccount } from "./accounts";
import { appUrl } from "./email";
import { db } from "./supabase/admin";
import { attachmentType, FILE_MAX, fileProblem, itemProblem, mimeOf, type LibraryEntry, type LibraryInput, type LibraryItem } from "./library-items";

/**
 * The library lives in one private storage bucket, which the app makes by itself, so nothing has to be set up:
 *   files/<uuid>/<name>   the files
 *   index/<time>.json     the list. Every change writes a new list (stored files are cached, so overwriting one can
 *                         show old contents); the last few are kept as a safety copy.
 * Each Instagram account after the first has its own folder with those two in it: account-<n>/
 */
const BUCKET = "library";
const KEEP = 5;
const store = () => db().storage.from(BUCKET);
const folder = async () => { const n = await currentAccount(); return n === 1 ? "" : `account-${n}/`; };
const missing = (e: { message?: string } | null) => /bucket not found/i.test(e?.message || "");

const href = (i: LibraryItem) => (i.kind === "text" ? null : `${appUrl()}/f/${i.id}`);

async function readIndex(): Promise<{ items: LibraryItem[]; files: string[] }> {
  const { data, error } = await store().list(`${await folder()}index`, { limit: 100, sortBy: { column: "name", order: "desc" } });
  if (error && !missing(error)) throw new Error(`The library could not be read: ${error.message}`);
  const files = (data || []).map((f) => f.name).filter((n) => /^\d+\.json$/.test(n)).sort().reverse();
  if (!files.length) return { items: [], files };
  // An unreadable list must never look like an empty one: the next save would then wipe it.
  const { data: blob, error: failed } = await store().download(`${await folder()}index/${files[0]}`);
  if (failed || !blob) throw new Error(`The library could not be read: ${failed?.message || "no data"}`);
  return { items: JSON.parse(await blob.text()) as LibraryItem[], files };
}

async function ensureBucket() {
  const { error } = await db().storage.createBucket(BUCKET, { public: false, fileSizeLimit: FILE_MAX });
  if (error && !/already exists/i.test(error.message)) throw new Error(`Could not prepare the library: ${error.message}`);
}

async function writeIndex(items: LibraryItem[], older: string[]) {
  if (!older.length) await ensureBucket();
  const time = Math.max(Date.now(), older[0] ? parseInt(older[0]) + 1 : 0);
  const { error } = await store().upload(`${await folder()}index/${time}.json`, JSON.stringify(items), { contentType: "application/json", upsert: false });
  if (error) throw new Error(`Could not save: ${error.message}`);
  const old = older.slice(KEEP - 1);
  if (old.length) { const at = await folder(); await store().remove(old.map((n) => `${at}index/${n}`)); }
}

export async function listLibrary(): Promise<LibraryEntry[]> {
  const { items } = await readIndex();
  return items.map((i) => ({ ...i, href: href(i) })).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
}

export async function libraryItem(id: string): Promise<LibraryEntry | null> {
  const found = (await readIndex()).items.find((i) => i.id === id);
  return found ? { ...found, href: href(found) } : null;
}

/** For the public address /f/<id>: a visitor hasn't chosen an account, so look in all of them. */
export async function publicItem(id: string): Promise<LibraryEntry | null> {
  for (const a of await accounts()) {
    const found = await withAccount(a.id, () => libraryItem(id));
    if (found) return found;
  }
  return null;
}

/** A one-time address the browser uploads to directly: files are too big to pass through the app itself. */
export async function prepareUpload(name: string, size: number): Promise<{ url: string; path: string; mime: string }> {
  const problem = fileProblem(name, size);
  if (problem) throw new Error(problem);
  await ensureBucket();
  const dot = name.lastIndexOf(".");
  const base = name.slice(0, dot).normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file";
  const path = `${await folder()}files/${randomUUID()}/${base}${name.slice(dot).toLowerCase()}`;
  const { data, error } = await store().createSignedUploadUrl(path);
  if (error || !data) throw new Error(`Could not prepare the upload: ${error?.message}`);
  return { url: data.signedUrl, path, mime: mimeOf(name)! };
}

export async function saveItem(input: LibraryInput): Promise<LibraryEntry> {
  const { items, files } = await readIndex();
  const before = input.id ? items.find((i) => i.id === input.id) : undefined;
  if (input.id && !before) throw new Error("This item no longer exists.");
  const problem = itemProblem(input);
  if (problem) throw new Error(problem);

  let file = input.kind === "file" ? before?.file : undefined;
  if (input.kind === "file" && input.file && input.file.path !== file?.path) {
    const at = await folder();
    if (!input.file.path.startsWith(at) || !/^files\/[0-9a-f-]{36}\/[\w-]+\.\w+$/.test(input.file.path.slice(at.length))) throw new Error("Choose the file again.");
    const { data, error } = await store().info(input.file.path);
    if (error || !data) throw new Error("The upload didn't arrive. Try again.");
    file = { path: input.file.path, name: input.file.name.slice(0, 120), size: data.size ?? 0, mime: mimeOf(input.file.path)! };
  }
  if (file && input.send_as === "file" && !attachmentType(file)) throw new Error("Instagram doesn't accept this file in the chat itself. Send it as a button.");
  const item: LibraryItem = {
    id: before?.id || randomUUID(),
    title: input.title.trim(),
    kind: input.kind,
    text: input.text.trim(),
    button_label: input.button_label.trim(),
    send_as: input.send_as === "file" ? "file" : "button",
    ...(input.kind === "link" ? { url: input.url } : {}),
    ...(file ? { file } : {}),
    updated_at: new Date().toISOString(),
  };
  // An automation that uses this item can't lose its link.
  if (before && item.kind === "text" && before.kind !== "text") {
    const used = await usedBy(before.id);
    if (used.length) throw new Error(`${usedText(used)} opens this. Keep it a file or link, or change the automation first.`);
  }
  await writeIndex(before ? items.map((i) => (i.id === item.id ? item : i)) : [...items, item], files);
  if (before?.file && before.file.path !== file?.path) await store().remove([before.file.path]);
  return { ...item, href: href(item) };
}

/** Returns why it can't be deleted, or null when it is gone. */
export async function deleteItem(id: string): Promise<string | null> {
  const used = await usedBy(id);
  if (used.length) return `${usedText(used)} still uses this. Choose something else there first.`;
  const { items, files } = await readIndex();
  const item = items.find((i) => i.id === id);
  if (!item) return null;
  await writeIndex(items.filter((i) => i.id !== id), files);
  if (item.file) await store().remove([item.file.path]);
  return null;
}

async function usedBy(id: string): Promise<string[]> {
  const { data, error } = await db().from("automations").select("name, steps, resource_url");
  if (error) throw new Error(error.message);
  return (data || []).filter((a) => JSON.stringify([a.steps, a.resource_url]).includes(`/f/${id}`)).map((a) => a.name as string);
}
const usedText = (names: string[]) => `The automation “${names[0]}”${names.length > 1 ? ` (and ${names.length - 1} more)` : ""}`;

/** A temporary address of the file itself. The bucket is private, so this is the only way in. */
export async function fileUrl(path: string, seconds = 3600): Promise<string> {
  const { data, error } = await store().createSignedUrl(path, seconds);
  if (error || !data) throw new Error(error?.message || "File not found");
  return data.signedUrl;
}

/** Deletes all files and the list of this account. For taking an account out of the app. */
export async function emptyLibrary() {
  const at = await folder();
  const look = async (dir: string) => {
    const { data, error } = await store().list(dir, { limit: 100 });
    if (error && !missing(error)) throw new Error(`The library could not be read: ${error.message}`);
    return (data || []).map((e) => ({ path: `${dir}/${e.name}`, isFolder: !e.id }));
  };
  for (const dir of [`${at}files`, `${at}index`]) {
    for (let round = 0; ; round++) {
      const found = await look(dir);
      const paths = (await Promise.all(found.map(async (e) => (e.isFolder ? (await look(e.path)).map((f) => f.path) : [e.path])))).flat();
      if (!paths.length) break;
      const { error } = await store().remove(paths);
      if (error || round > 200) throw new Error(`The library could not be emptied: ${error?.message || "files stay behind"}`);
    }
  }
}
