"use client";

import { useState } from "react";
import type { UpdateStatus } from "@/lib/update";
import { AskClaude } from "./ask-claude";
import { Fold } from "./fold";

/** "24 December 2026", from the date in the version. */
const madeOn = (version: string) => new Date(`${version.slice(0, 10).replaceAll(".", "-")}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const about = (s: UpdateStatus) => s.note || "Your Claude checks it and tells you what changes before you decide.";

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
        <AskClaude todo={s.databaseBehind ? "database" : "update"} />
        {!s.databaseBehind && <button type="button" onClick={notNow} className="btn">Not now</button>}
      </span>
    </section>
  );
}

/** Settings > Updates. One line that says if there is something new; the rest is behind the arrow. */
export function UpdateSettings({ status: s }: { status: UpdateStatus }) {
  const line = s.databaseBehind ? "your database still needs an update" : s.available ? (s.important ? "important security update" : "new version available") : s.latest ? "up to date" : "couldn't check";
  return (
    <Fold tour="updates" title="Updates" join=": " detail={s.databaseBehind || s.available ? <b className="font-semibold text-ink">{line}</b> : line} start={s.databaseBehind}>
      <div className="flex flex-wrap items-center justify-between gap-3 text-[15px]">
        <span className="min-w-[200px] flex-1">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <b className="font-semibold">Current version: v{s.name}</b>
            {s.available && <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${s.important ? "bg-orange/15" : "bg-green/25"}`}>New: v{s.latestName}</span>}
          </span>
          <span className="mt-1 block text-[13px] text-muted">{s.available ? about(s) : `${s.latest ? "You have the newest version" : "Couldn't check for a new version"} · ${madeOn(s.version)}`}</span>
        </span>
        {s.databaseBehind ? <AskClaude todo="database" /> : s.available && <AskClaude todo="update" />}
      </div>
      <p className="mt-4 text-[13px] text-muted">New versions come from GitHub. Your Claude will check each new version and ask you first.{s.changed && " You changed this app yourself, so Claude keeps your changes."}</p>
    </Fold>
  );
}
