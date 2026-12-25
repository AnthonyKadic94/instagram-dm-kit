"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import * as library from "@/lib/library";
import type { LibraryEntry, LibraryInput } from "@/lib/library-items";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
  await requireOwner();
  try {
    return { ok: true, data: await work() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function loadLibrary(): Promise<Result<LibraryEntry[]>> {
  return attempt(() => library.listLibrary());
}

export async function startUpload(name: string, size: number) {
  return attempt(() => library.prepareUpload(String(name), Number(size)));
}

export async function saveLibraryItem(input: LibraryInput): Promise<Result<LibraryEntry>> {
  const r = await attempt(() => library.saveItem(input));
  if (r.ok) revalidatePath("/automations", "layout");
  return r;
}

/** Returns why it can't be deleted, or null. */
export async function deleteLibraryItem(id: string): Promise<string | null> {
  const r = await attempt(() => library.deleteItem(id));
  if (!r.ok) return r.error;
  if (!r.data) revalidatePath("/automations", "layout");
  return r.data;
}
