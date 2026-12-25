"use client";

/** Public replies as pills: type one, press Add. Tap a pill's text to edit it, ✕ to remove it. */
export function ReplyPills({ replies, draft, onDraft, onChange }: { replies: string[]; draft: string; onDraft: (v: string) => void; onChange: (r: string[]) => void }) {
  const add = () => {
    onChange(withDraft(replies, draft));
    onDraft("");
  };
  return (
    <div className="space-y-3">
      <div className="relative max-w-md">
        <input
          className="input pr-20"
          aria-label="New public reply"
          value={draft}
          placeholder="Type a reply…"
          enterKeyHint="done"
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            add();
          }}
        />
        <button type="button" className="btn-primary btn-sm absolute right-1.5 top-1/2 -translate-y-1/2" disabled={!draft.trim()} onClick={add}>Add</button>
      </div>
      {!!replies.length && (
        <ul className="flex flex-wrap gap-2">
          {replies.map((r, i) => (
            <li key={`${i}-${r}`} className="fade-in flex max-w-full items-center rounded-[20px] bg-solid text-[14px] font-medium shadow-[0_1px_3px_rgba(20,21,23,0.1)]">
              <button
                type="button"
                title="Tap to edit"
                className="min-w-0 break-words py-2 pl-4 text-left"
                onClick={() => {
                  // keep whatever was being typed, then bring this reply back into the field
                  onChange(withDraft(replies.filter((_, j) => j !== i), draft));
                  onDraft(r);
                }}
              >
                {r}
              </button>
              <button type="button" aria-label={`Remove reply: ${r}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:text-red active:scale-90" onClick={() => onChange(replies.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {!replies.length && <p className="text-[13px] text-muted">Add at least one reply, otherwise nothing is posted under the comment.</p>}
    </div>
  );
}

export function withDraft(replies: string[], draft: string) {
  const t = draft.trim();
  return t && !replies.includes(t) ? [...replies, t] : replies;
}
