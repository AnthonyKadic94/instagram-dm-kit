import { useRef } from "react";
import { normalize } from "@/lib/keywords";

/** The words with what is typed added to it. Capitals and accents make no difference, so "Guide" next to "guide" is one word. */
export function addWords(words: string[], typed: string) {
  const out = [...words];
  for (const w of typed.split(",").map((x) => x.replace(/\s+/g, " ").trim())) if (w && !out.some((x) => (normalize(x) || x) === (normalize(w) || w))) out.push(w);
  return out;
}

/** One gray box: every word is a white pill, and the field for the next one comes after them. The box grows with the words. */
export function KeywordBox({ id, words, draft, disabled, onDraft, onChange }: { id: string; words: string[]; draft: string; disabled?: boolean; onDraft: (v: string) => void; onChange: (words: string[]) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const add = () => {
    if (draft.trim()) onChange(addWords(words, draft));
    onDraft("");
    field.current?.focus();
  };
  return (
    <div className={`flex min-h-11 flex-wrap items-center gap-1.5 rounded-2xl border-2 border-transparent bg-fill p-1 transition-colors focus-within:border-ink ${disabled ? "opacity-60" : "cursor-text"}`} onClick={(e) => { if (e.target === e.currentTarget) field.current?.focus(); }}>
      {words.map((w) => (
        <span key={w} className="fade-in flex h-8 max-w-full items-center rounded-full bg-solid pl-3.5 text-[15px] font-medium shadow-[0_1px_3px_rgba(20,21,23,0.1)]">
          <span className="min-w-0 truncate">{w}</span>
          <button type="button" aria-label={`Remove ${w}`} disabled={disabled} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-[12px] text-muted transition hover:text-red active:scale-90" onClick={() => onChange(words.filter((x) => x !== w))}>✕</button>
        </span>
      ))}
      <span className="flex min-w-[150px] flex-1 items-center">
        <input
          ref={field} id={id} value={draft} disabled={disabled} enterKeyHint="done" autoCapitalize="none" autoComplete="off"
          placeholder={words.length ? "Add another" : "Type a word"}
          className="h-8 w-full min-w-0 bg-transparent px-2.5 text-base outline-none placeholder:text-muted md:text-[15px]"
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
            else if (e.key === "Backspace" && !draft && words.length) onChange(words.slice(0, -1));
          }}
        />
        <button type="button" aria-label="Add this keyword" title="Add" disabled={disabled || !draft.trim()} onClick={add} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-on-ink transition active:scale-90 disabled:cursor-default disabled:opacity-25">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </span>
    </div>
  );
}
