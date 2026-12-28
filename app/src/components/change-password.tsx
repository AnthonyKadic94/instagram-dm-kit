"use client";

import { useState } from "react";
import { changePassword } from "@/app/(dashboard)/settings/password-actions";
import { Popup } from "./popup";

/** Settings > Login: a new password, after typing the one you have now. */
export function ChangePassword({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState("");
  const close = () => { if (!busy) setOpen(false); };
  const save = async (form: HTMLFormElement) => {
    const f = new FormData(form), get = (k: string) => String(f.get(k) || "");
    if (get("next") !== get("again")) return setProblem("The two new passwords aren't the same.");
    setBusy(true);
    setProblem("");
    const said = await changePassword(get("now"), get("next")).catch(() => "That didn't work. Check your internet connection and try again.");
    setBusy(false);
    if (said) return setProblem(said);
    setDone(true);
    setOpen(false);
  };
  return (
    <div className="flex items-center justify-between gap-4 text-[15px]">
      <span>
        Password
        <span role="status" className="block text-[13px] text-muted">{done ? "Changed. Your other devices have to log in again, within an hour." : "You need the password you have now to change it."}</span>
      </span>
      <button type="button" onClick={() => { setProblem(""); setDone(false); setOpen(true); }} className="btn shrink-0">Change</button>
      <Popup open={open} title="Change your password" text="Save the new one in your password manager. Your other devices have to log in again." onCancel={close}
        body={
          <form id="change-password" onSubmit={(e) => { e.preventDefault(); void save(e.currentTarget); }} className="space-y-4">
            <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
            <div><label className="label" htmlFor="password-now">The password you have now</label><input id="password-now" name="now" type="password" required autoComplete="current-password" className="input" /></div>
            <div><label className="label" htmlFor="password-next">New password (at least 10 characters)</label><input id="password-next" name="next" type="password" required minLength={10} maxLength={72} autoComplete="new-password" className="input" /></div>
            <div><label className="label" htmlFor="password-again">The new password again</label><input id="password-again" name="again" type="password" required maxLength={72} autoComplete="new-password" className="input" /></div>
            {problem && <p role="alert" className="text-[13px] font-medium text-red">{problem}</p>}
          </form>
        }>
        <button type="submit" form="change-password" disabled={busy} aria-busy={busy} className="btn-primary">{busy ? "Saving…" : "Change password"}</button>
        <button type="button" disabled={busy} onClick={close} className="btn">Cancel</button>
      </Popup>
    </div>
  );
}
