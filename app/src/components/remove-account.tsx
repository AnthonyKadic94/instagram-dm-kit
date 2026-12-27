"use client";

import { useState, useTransition } from "react";
import { removeInstagramAccount, sizeOfAccount } from "@/app/(dashboard)/actions";
import { HoldButton } from "./hold-button";
import { Popup } from "./popup";

const many = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

/** The bin next to an Instagram account in Settings. Says what goes, and works only when the button is held down. */
export function RemoveAccount({ id, name, here }: { id: number; name: string; here: boolean }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState<{ automations: number; contacts: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const show = () => {
    setError(null);
    setOpen(true);
    sizeOfAccount(id).then(setSize, () => {});
  };
  const remove = () => start(async () => {
    const r = await removeInstagramAccount(id).catch(() => ({ error: "No connection. Check your internet." }));
    if ("error" in r) return setError(r.error);
    // The whole app loads again: nothing of this account stays on the screen.
    location.assign(`/settings?removed=${r.finished ? "1" : "later"}`);
  });
  return (
    <>
      <button type="button" aria-label={`Remove @${name}`} title="Remove" onClick={show} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-fill text-muted transition hover:text-red active:scale-95">
        <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 6.5h16M9 6.5V4h6v2.5M6 6.5l1 13.5h10l1-13.5M10 10.5v6M14 10.5v6" /></svg>
      </button>
      <Popup open={open} onCancel={() => { if (!busy) setOpen(false); }} title="Remove this account?"
        text={<>Its automations stop, and everything of <b className="private font-semibold text-ink">@{name}</b> is deleted from this app{size && <>: <b className="font-semibold text-ink">{many(size.automations, "automation")}</b> and <b className="font-semibold text-ink">{many(size.contacts, "contact")}</b></>}, with all messages, results, files and settings. Files it already sent stop opening. You can&apos;t undo it.</>}>
        <p className="mb-2 text-[13px] text-muted">
          Your Instagram account itself doesn&apos;t change. Want to keep the contacts?{" "}
          {/* A plain link: the whole app loads again for that account. */}
          <a className="link" href={here ? "/contacts" : `/api/account?to=${id}&next=/contacts`}>Download the list first</a>
        </p>
        {error && <p role="alert" className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">Not removed: {error}</p>}
        <HoldButton busy={busy} busyText="Removing…" onHold={remove}>Hold to remove</HoldButton>
        <button type="button" autoFocus className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </Popup>
    </>
  );
}
