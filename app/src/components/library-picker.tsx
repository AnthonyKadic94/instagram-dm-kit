"use client";

import { useEffect, useState } from "react";
import { loadLibrary } from "@/app/(dashboard)/automations/library/actions";
import { describe, hasButton, textProblem, type LibraryEntry } from "@/lib/library-items";
import { textLimit, textSize } from "@/lib/types";
import { LibraryForm } from "./library-form";
import { Popup } from "./popup";

export const KIND_ICON = { file: "📄", link: "🔗", text: "💬" } as const;

/**
 * Pop-up to choose something from the library, or add it on the spot.
 * linksOnly: only things that can sit behind a button. compose: shows the message first, so it can be changed before sending.
 */
export function LibraryPicker({ open, onClose, onPick, linksOnly, compose }: { open: boolean; onClose: () => void; onPick: (item: LibraryEntry, text: string) => void; linksOnly?: boolean; compose?: (item: LibraryEntry) => string }) {
  const [items, setItems] = useState<LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{ item: LibraryEntry; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let here = true;
    loadLibrary().then(
      (r) => { if (here) { if (r.ok) setItems(r.data); setError(r.ok ? null : r.error); } },
      () => here && setError("No connection. Check your internet."),
    );
    return () => { here = false; };
  }, [open]);

  const close = () => { setAdding(false); setDraft(null); onClose(); };
  const choose = (item: LibraryEntry) => {
    setAdding(false);
    if (compose) return setDraft({ item, text: compose(item) });
    close();
    onPick(item, item.text);
  };
  const list = items?.filter((i) => !linksOnly || i.href);
  const problem = draft && textProblem(draft.item, draft.text);
  const button = !!draft && hasButton(draft.item);

  return (
    <Popup
      open={open}
      onCancel={() => { if (!adding) close(); }} // a tap next to the form must not throw it away
      title={adding ? "Add to your library" : draft ? draft.item.title : "Your library"}
      text={adding ? "It stays here, so you can use it again." : draft ? "Change the message if you like, then send it." : linksOnly ? "Choose what the button opens." : "Choose what you want to send."}
      body={
        adding ? <LibraryForm linksOnly={linksOnly} onCancel={() => setAdding(false)} onSaved={(i) => { setItems((l) => [i, ...(l || [])]); choose(i); }} />
        : draft ? (
          <div className="space-y-3">
            <label className="block">
              <span className="label flex justify-between gap-3">Message <span className={`num ${problem ? "text-red" : ""}`}>{textSize(draft.text, button)} / {textLimit(button)}</span></span>
              <textarea className="input" rows={4} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            </label>
            {draft.item.kind !== "text" && (
              <p className="flex min-w-0 items-center gap-2 text-[14px] text-muted">
                <span aria-hidden>{KIND_ICON[draft.item.kind]}</span>
                <span className="min-w-0 truncate">{button ? <>Button “{draft.item.button_label}” · {describe(draft.item)}</> : <>{draft.item.file?.name}</>}</span>
              </p>
            )}
            {problem && <p role="alert" className="text-[14px] text-red">{problem}</p>}
          </div>
        ) : error ? <p role="alert" className="py-4 text-[15px] text-red">{error}</p>
        : !list ? <p className="flex items-center gap-2 py-6 text-muted"><span className="spinner" /> Loading…</p>
        : !list.length ? <p className="py-4 text-[15px] text-muted">Nothing here yet. Add a PDF, a link{linksOnly ? "" : " or a ready-made message"} and it stays in your library.</p>
        : (
          <ul className="space-y-1">
            {list.map((i) => (
              <li key={i.id}>
                <button type="button" className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-fill active:scale-[0.99]" onClick={() => choose(i)}>
                  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fill text-lg">{KIND_ICON[i.kind]}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{i.title}</span>
                    <span className="block truncate text-[13px] text-muted">{describe(i)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      }
    >
      {adding ? null : draft ? (
        <>
          <button type="button" className="btn-primary" disabled={!!problem} onClick={() => { const { item, text } = draft; close(); onPick(item, text); }}>Send</button>
          <button type="button" className="btn" onClick={() => setDraft(null)}>Back</button>
        </>
      ) : (
        <>
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>+ Add something new</button>
          <button type="button" className="btn" onClick={close}>Cancel</button>
        </>
      )}
    </Popup>
  );
}
