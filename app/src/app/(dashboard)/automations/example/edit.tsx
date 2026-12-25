"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Popup } from "@/components/popup";
import { MOST_REELS, type ExampleSettings } from "@/lib/example";
import type { ExampleReel } from "@/lib/example-load";
import { saveExampleSettings } from "../../actions";

const STEPS = ["of viewers comment the word", "of them tap the DM button", "of them leave their email", "of them buy through the link"];
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
const number = (s: string) => Number(s.trim().replace(",", "."));

/** Edit button of the dummy automation. Everything is in one pop-up; nothing here touches a real automation. */
export function EditExample({ settings, reels, shown, totals }: { settings: ExampleSettings; reels: ExampleReel[]; /** Reels it uses now. */ shown: string[]; /** All reels together, top to bottom. */ totals: number[] }) {
  const start = () => ({
    name: settings.name, word: settings.word, button: settings.button, reels: shown,
    rates: settings.rates?.map(String) ?? totals.slice(1).map((n, i) => String(Number(((n / (totals[i] || 1)) * 100).toPrecision(i ? 2 : 3)))),
  });
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(start);
  const [form, setForm] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useTransition();
  const router = useRouter();
  const set = (patch: Partial<typeof form>) => { setError(null); setForm((f) => ({ ...f, ...patch })); };
  const same = (a: string[], b: string[]) => a.join() === b.join();
  const close = () => { if (!busy) setOpen(false); };

  const save = () => {
    if (!form.name.trim() || !form.word.trim() || !form.button.trim()) return setError("Fill in the title, the word and the button.");
    const rates = form.rates.map(number);
    if (rates.some((n) => !(n > 0 && n <= 100))) return setError("Every percentage must be more than 0 and at most 100.");
    run(async () => {
      const problem = await saveExampleSettings({
        name: form.name, word: form.word, button: form.button,
        reels: same(form.reels, first.reels) ? settings.reels : form.reels,
        rates: same(form.rates, first.rates) ? settings.rates : rates,
      }).catch(() => "No connection. Check your internet.");
      if (problem) return setError(`Not saved: ${problem}`);
      setOpen(false);
      router.refresh();
    });
  };
  const pick = (id: string) => {
    const on = form.reels.includes(id);
    if (on && form.reels.length === 1) return setError("Keep at least one reel.");
    if (!on && form.reels.length >= MOST_REELS) return setError(`You can choose up to ${MOST_REELS} reels.`);
    set({ reels: on ? form.reels.filter((x) => x !== id) : [...form.reels, id] });
  };
  const field = (key: "name" | "word" | "button", label: string, most: number) => (
    <label className="block min-w-0"><span className="label">{label}</span><input className="input" value={form[key]} maxLength={most} onChange={(e) => set({ [key]: e.target.value })} /></label>
  );

  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => { const now = start(); setFirst(now); setForm(now); setError(null); setOpen(true); }}>Edit</button>
      <Popup
        open={open}
        onCancel={close}
        title="Edit the dummy automation"
        text="Only for showing. It never answers anybody."
        body={
          <div className="space-y-4 pb-1">
            {field("name", "Title", 60)}
            <div className="grid grid-cols-2 gap-3">{field("word", "Word they comment", 40)}{field("button", "Button in the DM", 20)}</div>
            {reels.length > 0 && (
              <div>
                <span className="label">Reels ({form.reels.length} chosen, most viewed first)</span>
                <div role="group" aria-label="Reels" className="no-scrollbar -mx-2 flex gap-2.5 overflow-x-auto px-3 py-2">
                  {reels.map((r) => {
                    const on = form.reels.includes(r.id);
                    return (
                      <button key={r.id} type="button" role="checkbox" aria-checked={on} aria-label={r.title} title={r.title} onClick={() => pick(r.id)} className={`relative h-28 w-20 shrink-0 overflow-hidden rounded-2xl bg-off transition-[transform,opacity] duration-300 active:scale-95 ${on ? "ring-[3px] ring-ink ring-offset-2 ring-offset-solid" : "opacity-60"}`}>
                        {r.image && <img src={r.image} alt="" loading="lazy" className="h-full w-full object-cover" />}
                        {on && <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-on-ink"><svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>}
                        {r.views !== null && <span className="num absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-5 text-left text-[11px] font-semibold text-white">{short(r.views)} views</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div>
              <span className="label">Conversion</span>
              <ul className="space-y-2">
                {STEPS.map((label, i) => (
                  <li key={label}>
                    <label className="flex items-center gap-3 text-[15px]">
                      <span className="relative shrink-0"><input inputMode="decimal" className="input num !w-24 !pr-8 text-right" value={form.rates[i]} maxLength={6} onChange={(e) => set({ rates: form.rates.map((r, k) => (k === i ? e.target.value : r)) })} /><span aria-hidden className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted">%</span></span>
                      <span className="min-w-0 leading-tight">{label}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[13px] text-muted">The numbers in the funnel are worked out from these and the views of the reels.</p>
            </div>
          </div>
        }
      >
        {error && <p role="alert" className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">{error}</p>}
        <button type="button" className="btn-save" disabled={busy} onClick={save}>{busy ? <><span className="spinner" /> Saving…</> : "Save"}</button>
        <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
      </Popup>
    </>
  );
}
