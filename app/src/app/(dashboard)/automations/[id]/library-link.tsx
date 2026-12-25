"use client";

import { useState } from "react";
import { KIND_ICON, LibraryPicker } from "@/components/library-picker";
import { Eye, Private, RevealArea } from "@/components/private";
import { describe, type LibraryEntry } from "@/lib/library-items";

/** Link field that can also hold something from the library; that shows its name instead of a long address. */
export function LibraryLink({ id, className, value, placeholder, items, onItem, onChange }: { id?: string; className: string; value: string; placeholder: string; items: LibraryEntry[]; onItem: (i: LibraryEntry) => void; onChange: (v: string, item?: LibraryEntry) => void }) {
  const [open, setOpen] = useState(false);
  const secret = !!value || placeholder !== "https://…"; // the placeholder can hold the real link too
  const chosen = value ? items.find((i) => i.href === value) : undefined;
  return (
    <>
      {chosen ? (
        <>
        <div className={`${className} flex !h-10 items-center gap-3 !py-0 !pr-1.5 leading-tight`}>
          <span aria-hidden className="text-lg">{KIND_ICON[chosen.kind]}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium">{chosen.title}</span>
            <span className="block truncate text-[12px] text-muted">{chosen.kind === "link" ? <Private>{describe(chosen)}</Private> : describe(chosen)}</span>
          </span>
          <button type="button" aria-label="Remove" className="btn h-7 w-7 shrink-0 !p-0 text-[13px]" onClick={() => onChange("")}>✕</button>
        </div>
        <button type="button" className="btn btn-sm mt-2" onClick={() => setOpen(true)}>📚 Choose another</button>
        </>
      ) : (
        <RevealArea>
          <div className="relative">
          <input id={id} aria-label="Link to open" className={`${className} !h-10 text-ellipsis ${secret ? "private private-link" : ""}`} type="url" inputMode="url" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
          {secret && <Eye className="absolute right-1.5 top-1/2 !my-0 -translate-y-1/2" />}
          </div>
          <button type="button" className="btn btn-sm mt-2" onClick={() => setOpen(true)}>📚 Choose from your library</button>
        </RevealArea>
      )}
      <LibraryPicker linksOnly open={open} onClose={() => setOpen(false)} onPick={(i) => { onItem(i); onChange(i.href!, i); }} />
    </>
  );
}
