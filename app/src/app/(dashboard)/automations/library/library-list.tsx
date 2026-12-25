"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { HoldButton } from "@/components/hold-button";
import { LibraryForm } from "@/components/library-form";
import { KIND_ICON } from "@/components/library-picker";
import { Private } from "@/components/private";
import { Popup } from "@/components/popup";
import { describe, type LibraryEntry } from "@/lib/library-items";
import { deleteLibraryItem } from "./actions";

export function LibraryList({ items }: { items: LibraryEntry[] }) {
  const [editing, setEditing] = useState<LibraryEntry | "new" | null>(null);
  const [asking, setAsking] = useState<LibraryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  if (editing) {
    return (
      <section className="card max-w-2xl p-5">
        <h2 className="card-title mb-4">{editing === "new" ? "Add to your library" : `Change “${editing.title}”`}</h2>
        <LibraryForm item={editing === "new" ? undefined : editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />
      </section>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md px-1 text-[14px] text-muted">Files, links and ready-made messages. Send them from a chat with the + button, or put them behind a button in an automation.</p>
        {items.length > 0 && <button type="button" className="btn-primary" onClick={() => setEditing("new")}>+ Add</button>}
      </div>
      <div className="card overflow-hidden">
        {!items.length && (
          <EmptyState icon="📚" title="Your library is empty" text="Upload a PDF, save a link or write a message you send often.">
            <button type="button" className="btn-primary" onClick={() => setEditing("new")}>+ Add the first one</button>
          </EmptyState>
        )}
        <ul>
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fill text-lg">{KIND_ICON[i.kind]}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{i.title}</span>
                <span className="block truncate text-[13px] text-muted">{i.kind === "link" ? <Private>{describe(i)}</Private> : describe(i)}</span>
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {i.href && <a className="btn btn-sm" href={i.href} target="_blank" rel="noopener noreferrer">Open</a>}
                  <button type="button" className="btn btn-sm" onClick={() => setEditing(i)}>Change</button>
                  <button type="button" className="btn-danger btn-sm" onClick={() => { setError(null); setAsking(i); }}>Delete</button>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <Popup open={!!asking} onCancel={() => setAsking(null)} title={`Delete “${asking?.title || ""}”?`} text={error || (asking?.kind === "text" ? "You can't undo this. Messages you already sent stay." : "You can't undo this. Buttons you already sent to people stop working.")}>
        {!error && <HoldButton busy={pending} onHold={() => start(async () => {
          const why = await deleteLibraryItem(asking!.id).catch(() => "No connection. Check your internet.");
          if (why) return setError(why);
          setAsking(null);
          router.refresh();
        })}>Hold to delete</HoldButton>}
        <button type="button" className="btn" disabled={pending} onClick={() => setAsking(null)}>{error ? "OK" : "Cancel"}</button>
      </Popup>
    </>
  );
}
