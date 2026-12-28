"use client";

import { useState } from "react";
import { confirmTwoStep, startTwoStep, stopTwoStep } from "@/app/(dashboard)/settings/two-step-actions";
import { Popup } from "./popup";

/** Settings > Login: a code from the phone, besides the password. */
export function TwoStep({ on }: { on: boolean }) {
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [stop, setStop] = useState(false);
  const [problem, setProblem] = useState("");
  const work = async (job: () => Promise<string | null | void>) => {
    setBusy(true);
    setProblem("");
    const said = await job().catch(() => "That didn't work. Check your internet connection and try again.");
    setProblem(said || "");
    setBusy(false);
    return !said;
  };
  const begin = () => work(async () => { const r = await startTwoStep(); if ("error" in r) return r.error; setCode(""); setSetup(r); });
  const confirm = async () => { if (await work(() => confirmTwoStep(setup!.id, code))) setSetup(null); };
  const turnOff = async () => { if (await work(stopTwoStep)) setStop(false); };
  const error = problem && <p role="alert" className="mt-3 text-[13px] font-medium text-red">{problem}</p>;
  return (
    <div>
      <label className="flex cursor-pointer items-center justify-between gap-4 text-[15px]">
        <span>
          <span className="flex items-center gap-2">
            Two-step login
            <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${on ? "bg-green/25" : "bg-fill text-muted"}`}>{on ? "On" : "Off"}</span>
          </span>
          <span className="mt-0.5 block text-[13px] text-muted">{on ? "You log in with your password and a code from the authenticator app on your phone." : "Also asks for a code from an app on your phone, so your password alone isn't enough."}</span>
        </span>
        {/* It only moves when it really is on or off: after the code, or after the warning. */}
        <input type="checkbox" role="switch" className="switch" checked={on} disabled={busy} aria-busy={busy} onChange={() => { setProblem(""); if (on) setStop(true); else void begin(); }} />
      </label>
      {!setup && !stop && error}
      <Popup open={!!setup} title="Turn on two-step login" text="Use an authenticator app, such as Google Authenticator or the Passwords app on your iPhone." onCancel={() => setSetup(null)}
        body={setup && (
          <form id="two-step" onSubmit={(e) => { e.preventDefault(); void confirm(); }} className="space-y-4">
            <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="mx-auto rounded-2xl bg-white p-2" />
            <p className="text-[13px] text-muted">Scan this with the app, or type this code in it: <code className="select-all break-all text-ink">{setup.secret}</code></p>
            <div>
              <label className="label" htmlFor="two-step-code">The 6 numbers the app shows</label>
              <input id="two-step-code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="input num" />
            </div>
            {error}
          </form>
        )}>
        <button type="submit" form="two-step" disabled={busy} aria-busy={busy} className="btn-primary">{busy ? "Checking…" : "Turn on"}</button>
        <button type="button" onClick={() => setSetup(null)} className="btn">Cancel</button>
      </Popup>
      <Popup open={stop} title="Turn off two-step login?" text="Are you sure? After this, your password alone is enough to log in. The link with your phone is deleted, so to turn it on again you scan a new QR code." onCancel={() => setStop(false)} body={error || undefined}>
        <button type="button" onClick={() => setStop(false)} className="btn-primary">Keep it on</button>
        <button type="button" disabled={busy} aria-busy={busy} onClick={turnOff} className="btn text-red">{busy ? "Turning off…" : "Turn off"}</button>
      </Popup>
    </div>
  );
}
