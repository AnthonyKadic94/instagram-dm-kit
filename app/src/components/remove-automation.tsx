"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { archiveAutomation, deleteAutomation, unarchiveAutomation } from "@/app/(dashboard)/actions";
import { HoldButton } from "./hold-button";
import { Popup } from "./popup";

const OFFLINE = "No connection. Check your internet.";

/** "Are you sure?" with Cancel, Archive and Delete (an archived one can only be deleted). onGone runs once it is really done. */
export function RemovePopup({ id, name, live, archived, open, onClose, onGone }: { id: string; name: string; live?: boolean; archived?: boolean; open: boolean; onClose: () => void; onGone: () => void }) {
  const [busy, start] = useTransition();
  const [doing, setDoing] = useState<"archive" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };
  const run = (what: "archive" | "delete") => {
    setDoing(what);
    setError(null);
    start(async () => {
      const problem = await (what === "archive" ? archiveAutomation(id) : deleteAutomation(id)).catch(() => OFFLINE);
      if (problem) return setError(problem);
      onClose();
      onGone();
    });
  };
  const text = archived
    ? "This deletes the automation and its run history. You can't undo it."
    : `Archive ${live ? "turns it off and keeps it" : "keeps it"}, so you can bring it back later. Delete removes it and its run history for good.`;
  return (
    <Popup open={open} onCancel={close} title={`Delete “${name}”?`} text={text}>
      {error && <p role="alert" className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">That didn&apos;t work: {error}</p>}
      <button type="button" autoFocus className="btn" disabled={busy} onClick={close}>Cancel</button>
      {!archived && (
        <button type="button" className="btn" disabled={busy} onClick={() => run("archive")}>
          {busy && doing === "archive" ? <><span className="spinner" /> Archiving…</> : "Archive"}
        </button>
      )}
      <HoldButton busy={busy && doing === "delete"} onHold={() => run("delete")}>Hold to delete</HoldButton>
    </Popup>
  );
}

/** Lets the card disappear, then loads the list again. */
function useCardGone() {
  const button = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const gone = async () => {
    const card = button.current?.closest("li");
    if (card && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      await card.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.94)" }], { duration: 220, easing: "ease-out", fill: "forwards" }).finished.catch(() => {});
    }
    router.refresh();
  };
  return { button, gone };
}

/** Bin on an automation card. */
export function BinButton({ id, name, live, archived }: { id: string; name: string; live?: boolean; archived?: boolean }) {
  const [open, setOpen] = useState(false);
  const { button, gone } = useCardGone();
  return (
    <>
      <button ref={button} type="button" aria-label={archived ? `Delete ${name}` : `Archive or delete ${name}`} title={archived ? "Delete" : "Archive or delete"} className="btn btn-sm ml-auto h-8 w-8 !p-0 text-muted" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 6.5h16M9 6.5V4h6v2.5M6 6.5l1 13.5h10l1-13.5M10 10.5v6M14 10.5v6" /></svg>
      </button>
      <RemovePopup id={id} name={name} live={live} archived={archived} open={open} onClose={() => setOpen(false)} onGone={() => void gone()} />
    </>
  );
}

/** Takes an automation out of the archive. It comes back turned off. */
export function RestoreButton({ id }: { id: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { button, gone } = useCardGone();
  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn btn-sm"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const problem = await unarchiveAutomation(id).catch(() => OFFLINE);
            setError(problem);
            if (!problem) await gone();
          })
        }
      >
        {busy ? <><span className="spinner" /> Restoring…</> : "Restore"}
      </button>
      {error && <span role="alert" className="text-[13px] text-red">Not restored: {error}</span>}
    </>
  );
}
