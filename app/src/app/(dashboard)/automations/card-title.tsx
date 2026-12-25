"use client";

import { useOptimistic, useState, useTransition } from "react";
import { LinkButton } from "@/components/nav";
import { Morph } from "@/components/morph";
import { PencilIcon } from "@/components/pencil-icon";
import { renameAutomation } from "../actions";

/** Card title: tap the name to open the automation, tap the pencil to rename it right here. */
export function CardTitle({ id, name }: { id: string; name: string }) {
  const [shown, setShown] = useOptimistic(name);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  if (draft === null)
    return (
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <h2 className="min-w-0 pt-0.5 text-[20px] font-bold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">
          <Morph name={`title-${id}`}><span className="block w-fit"><LinkButton href={`/automations/${id}`}>{shown}</LinkButton></span></Morph>
        </h2>
        <button type="button" aria-label={`Rename ${shown}`} title="Rename" className="-ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted transition hover:text-ink active:scale-90" onClick={() => { setError(null); setDraft(shown); }}><PencilIcon /></button>
        {error && <span className="text-[13px] text-red">{error}</span>}
      </div>
    );

  const next = draft.trim();
  return (
    <form
      className="fade-in order-last basis-full space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!next) return;
        setDraft(null);
        if (next === shown) return;
        start(async () => {
          setShown(next);
          setError(await renameAutomation(id, next));
        });
      }}
    >
      <input autoFocus className="input font-semibold" aria-label="Automation name" value={draft} enterKeyHint="done" onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setDraft(null)} />
      <div className="flex gap-2">
        <button type="submit" className="btn-save btn-sm" disabled={!next || next === shown}>Save name</button>
        <button type="button" className="btn btn-sm" onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>
  );
}
