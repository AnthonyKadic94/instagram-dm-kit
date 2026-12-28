"use client";

import { useState } from "react";
import type { UpdateStatus } from "@/lib/update";
import { AskClaude } from "./ask-claude";
import { Popup } from "./popup";

/** What is new: only the titles, on one line. */
const about = (s: UpdateStatus) => s.news.flatMap((v) => v.items).map((n) => n.title).join(" · ") || "Small improvements.";

/** Overview, at the top: the database is behind, or there is something new. */
export function UpdateNotice({ status: s }: { status: UpdateStatus }) {
  const [later, setLater] = useState(s.later);
  if (!s.databaseBehind && (!s.available || later)) return null;
  const notNow = async () => {
    setLater(true);
    const ok = await fetch("/api/update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ later: s.latest }) }).then((r) => r.ok, () => false);
    if (ok) return;
    setLater(false);
    alert("That didn't work. Check your internet connection and try again.");
  };
  return (
    <section role="status" className="card fade-in flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
      <span className="min-w-[200px] flex-1">
        <b className="block text-[16px] font-semibold leading-snug">{s.databaseBehind ? "Your database still needs an update" : `${s.important ? "Important security update" : "A new version of this app is available"}: version ${s.latestName}`}</b>
        <span className="block text-[14px] text-muted">{s.databaseBehind ? "Some parts of the app may not work until Claude finishes it." : about(s)}</span>
      </span>
      <span className="flex gap-2">
        <AskClaude todo={s.databaseBehind ? "database" : "update"} version={s.databaseBehind ? s.name : s.latestName} />
        {!s.databaseBehind && <button type="button" onClick={notNow} className="btn">Not now</button>}
      </span>
    </section>
  );
}

/** Everything that is new since the version you have, also what came in versions you skipped. */
function WhatsNew({ status: s }: { status: UpdateStatus }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>What&apos;s new</button>
      <Popup open={open} title={`What's new in version ${s.latestName}`} text={`Everything that was added since your version ${s.name}.`} onCancel={() => setOpen(false)}
        body={
          <div className="space-y-5">
            {s.news.map((v) => (
              <section key={v.name}>
                {s.news.length > 1 && <h3 className="mb-2 text-[13px] font-medium text-muted">Version {v.name}</h3>}
                <ul className="space-y-3">
                  {v.items.map((n) => <li key={n.title}><b className="block text-[15px] font-semibold leading-snug">{n.title}</b><span className="text-[14px] text-muted">{n.text}</span></li>)}
                </ul>
              </section>
            ))}
          </div>
        }>
        <button type="button" className="btn-primary" onClick={() => setOpen(false)}>Close</button>
      </Popup>
    </>
  );
}

/** Settings > App > App updates: the version you have, the one you can get, and what is in it. */
export function UpdateSettings({ status: s }: { status: UpdateStatus }) {
  const row = "flex min-h-11 items-center justify-between gap-4", value = "text-right";
  return (
    <section id="updates" className="card scroll-mt-6 p-5">
      <h2 className="card-title">App updates</h2>
      <dl className="mt-2 divide-y divide-ink/10 text-[15px]">
        <div className={row}><dt className="text-muted">Current version</dt><dd className={value}><b className="font-semibold">v{s.name}</b></dd></div>
        <div className={row}>
          <dt className="text-muted">Available version</dt>
          <dd className={value}>{s.available ? <b className={`rounded-full px-2.5 py-0.5 font-semibold ${s.important ? "bg-orange/15" : "bg-green/25"}`}>v{s.latestName}</b> : s.latest ? "You’re up to date" : "Couldn’t check, try again later"}</dd>
        </div>
      </dl>
      {(s.databaseBehind || s.available) && (
        <>
          <p className="mt-3 text-[13px] text-muted">
            {s.databaseBehind ? "This version is installed, but your database still misses a part. Claude adds it for you, after your yes." : "Claude does a security check first, and installs it after your yes."}
            {!s.databaseBehind && s.changed && " You changed this app yourself, so Claude keeps your changes."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <AskClaude todo={s.databaseBehind ? "database" : "update"} version={s.databaseBehind ? s.name : s.latestName} />
            {!s.databaseBehind && s.news.length > 0 && <WhatsNew status={s} />}
          </div>
        </>
      )}
    </section>
  );
}
