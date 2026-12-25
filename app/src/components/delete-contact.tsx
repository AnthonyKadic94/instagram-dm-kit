"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteContact } from "@/app/(dashboard)/actions";
import { HoldButton } from "./hold-button";
import { Popup } from "./popup";

/** Pop-up that deletes a contact after holding the button. onDeleted runs once it is really gone. */
export function DeleteContactPopup({ id, name, open, onClose, onDeleted }: { id: string; name: string; open: boolean; onClose: () => void; onDeleted: () => void }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };
  return (
    <Popup open={open} onCancel={close} title="Delete this contact?" text={<>This deletes <b className="private font-semibold text-ink">{name}</b> and all their data: messages, automation history and email address. You can&apos;t undo it.</>}>
      {error && <p role="alert" className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">Not deleted: {error}</p>}
      <HoldButton
        busy={busy}
        onHold={() =>
          start(async () => {
            const problem = await deleteContact(id).catch(() => "No connection. Check your internet.");
            if (problem) return setError(problem);
            onClose();
            onDeleted();
          })
        }
      >
        Hold to delete
      </HoldButton>
      <button type="button" autoFocus className="btn" disabled={busy} onClick={close}>Cancel</button>
    </Popup>
  );
}

/** Button on the contact page. */
export function DeleteContactButton({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn-danger" onClick={() => setOpen(true)}>Delete all data (GDPR)</button>
      <DeleteContactPopup id={id} name={name} open={open} onClose={() => setOpen(false)} onDeleted={() => { router.replace("/contacts"); router.refresh(); }} />
    </>
  );
}
