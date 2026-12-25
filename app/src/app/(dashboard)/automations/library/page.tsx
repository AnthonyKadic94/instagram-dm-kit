import { requireOwner } from "@/lib/auth";
import { listLibrary } from "@/lib/library";
import type { LibraryEntry } from "@/lib/library-items";
import { PillLinks } from "@/components/nav";
import { LibraryList } from "./library-list";
import { TABS_AUTOMATIONS } from "../tabs";

export const dynamic = "force-dynamic";

export default async function Library() {
  await requireOwner();
  let items: LibraryEntry[] = [];
  let error: string | null = null;
  try {
    items = await listLibrary();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return (
    <div className="space-y-4">
      <h1 className="page-title mb-2">Library</h1>
      <PillLinks options={TABS_AUTOMATIONS} current="library" />
      {error ? <div role="alert" className="card p-5 text-red">{error}</div> : <LibraryList items={items} />}
    </div>
  );
}
