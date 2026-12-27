"use client";

import { Fold } from "./fold";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState, useTransition } from "react";
import type { Check, HealthReport } from "@/lib/health";
import { fixHealth } from "@/app/(dashboard)/actions";
import { Popup } from "./popup";

const AGAIN_AFTER = 24 * 3600_000; // by itself once a day, as long as nothing was wrong
const REPORT_KEY = "health-report";
const LATER_KEY = "health-later";
const LATER_FOR = 24 * 3600_000;

type Ctx = { account: number; report: HealthReport | null; checking: boolean; failed: boolean; check: () => Promise<void> };
const HealthContext = createContext<Ctx>({ report: null, checking: false, failed: false, account: 1, check: async () => {} });

/** The last report of this device, if it is recent and found nothing wrong. After a problem every opening checks again, so a fixed problem disappears. */
function recent(key: string): HealthReport | null {
  try {
    const r = JSON.parse(localStorage.getItem(key) || "null") as HealthReport | null;
    return r && Date.now() - Date.parse(r.at) < AGAIN_AFTER && !broken(r).length && !warnings(r).length ? r : null;
  } catch {
    return null;
  }
}

/** Checks in the background when the app opens (pages don't wait for it), at most once a day while all is well. */
export function HealthProvider({ children, account = 1, url = "/api/health" }: { children: React.ReactNode; account?: number; url?: string }) {
  const key = account === 1 ? REPORT_KEY : `${REPORT_KEY}-${account}`; // every Instagram account has its own report
  const [state, setState] = useState<{ report: HealthReport | null; checking: boolean; failed: boolean }>({ report: null, checking: true, failed: false });

  const load = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const report = (await res.json()) as HealthReport;
      setState({ report, checking: false, failed: false });
      try { localStorage.setItem(key, JSON.stringify(report)); } catch {}
    } catch {
      setState((s) => ({ ...s, checking: false, failed: true }));
    }
  }, [url, key]);
  const check = useCallback(() => {
    setState((s) => ({ ...s, checking: true }));
    return load();
  }, [load]);

  useEffect(() => {
    let last = Date.now();
    const first = setTimeout(() => {
      const report = recent(key);
      if (!report) return void load();
      last = Date.parse(report.at);
      setState({ report, checking: false, failed: false });
    }, 0);
    const back = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < AGAIN_AFTER) return;
      last = Date.now();
      void check();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      clearTimeout(first);
      document.removeEventListener("visibilitychange", back);
    };
  }, [load, check, key]);

  return <HealthContext value={{ ...state, account, check }}>{children}</HealthContext>;
}

const useHealth = () => useContext(HealthContext);
/** Checked, and nothing is broken: the tour waits for this (tour.tsx). */
export const useAllWell = () => { const { report, checking } = useHealth(); return !checking && !!report && !broken(report).length; };
const broken = (r: HealthReport | null) => (r?.checks || []).filter((c) => c.status === "broken");
const warnings = (r: HealthReport | null) => (r?.checks || []).filter((c) => c.status === "warn");
/** "at 14:05" today, otherwise "yesterday at 14:05" or "on Monday at 14:05". */
function clock(iso: string) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400_000);
  return days === 0 ? `at ${t}` : days === 1 ? `yesterday at ${t}` : `on ${d.toLocaleDateString("en", { weekday: "long" })} at ${t}`;
}
const things = (n: number) => (n === 1 ? "1 thing needs" : `${n} things need`);

/** Line under the app name. Only changes when something is broken. */
export function HeaderStatus() {
  if (!broken(useHealth().report).length) return <span className="truncate text-[11px] leading-none text-muted">by AgenticImpala.com</span>;
  return (
    <span className="flex items-center gap-1.5 text-[11px] leading-none text-muted">
      <i className="h-1.5 w-1.5 shrink-0 rounded-full bg-red" />
      <b className="font-semibold text-red">Action needed</b>
    </span>
  );
}

/** The same, as a dot on the logo: the narrow menu of a tablet has no room for words. */
export function HealthDot({ className = "" }: { className?: string }) {
  if (!broken(useHealth().report).length) return null;
  return <i role="img" aria-label="Action needed" className={`h-2.5 w-2.5 rounded-full bg-red ${className}`} />;
}

/** Under the Overview title: the result of the last check in one line. Opens the full list in Settings. */
export function HealthSummary() {
  const { report, checking, failed } = useHealth();
  const bad = broken(report).length;
  const warn = warnings(report).length;
  const ok = (report?.checks || []).filter((c) => c.status === "ok").length;
  const time = report && clock(report.at);
  if (!failed && (bad || warn)) return null; // the cards below already say it

  let dot = "bg-green";
  let title = "All systems working";
  let detail = `${ok} checks passed ${time}`;
  if (checking) [dot, title, detail] = ["", "Checking all systems…", ""];
  else if (failed || !report) [dot, title, detail] = ["bg-orange", "Couldn't check the systems", "check your internet connection"];

  return (
    <Link href="/settings#health" className="inline-flex max-w-full items-center gap-2.5 rounded-[20px] bg-tint/70 px-4 py-2 text-[14px] transition active:scale-[0.98]">
      {dot ? <i className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} /> : <span className="spinner shrink-0" />}
      <span role="status">
        <b className="font-semibold">{title}</b>
        {detail && <span className="text-muted"> · {detail}</span>}
      </span>
    </Link>
  );
}

/** Red card that stays until everything is fixed, plus a pop-up when something is newly broken. */
export function HealthAlert() {
  const { report, account } = useHealth();
  const [closed, setClosed] = useState<string | null>(null);
  const bad = broken(report);
  const warn = warnings(report);
  if (!report || (!bad.length && !warn.length)) return null;

  const key = bad.map((c) => c.id).sort().join(",");
  const later = () => {
    snooze(key, account);
    setClosed(key);
  };
  const title = `Action needed: ${things(bad.length)} fixing`;
  return (
    <>
      {!!bad.length && (
        <section role="alert" className="fade-in rounded-[28px] border-2 border-red bg-solid p-5">
          <h2 className="card-title flex items-center gap-2.5"><Mark tone="red" />{title}</h2>
          <p className="mb-4 mt-1 text-[15px] text-muted">Your automations may not reply to people until this is done.</p>
          <Problems checks={bad} />
        </section>
      )}
      {!!warn.length && (
        <Fold className="fade-in" mark={<Mark tone="orange" />} title="Good to know" detail={warn.map((c) => c.name).join(", ")}>
          <Problems checks={warn} />
        </Fold>
      )}
      <Popup open={!!bad.length && closed !== key && !snoozed(key, account)} onCancel={later} title={title} text="Your automations may not reply to people until this is done." body={<Problems checks={bad} onLeave={() => setClosed(key)} />}>
        <button type="button" className="btn" onClick={later}>Remind me tomorrow</button>
      </Popup>
    </>
  );
}

const laterKey = (account: number) => (account === 1 ? LATER_KEY : `${LATER_KEY}-${account}`);

function snooze(key: string, account: number) {
  try {
    localStorage.setItem(laterKey(account), JSON.stringify({ key, until: Date.now() + LATER_FOR }));
  } catch {} // private browsing: the pop-up then simply returns on the next visit
}

/** "Remind me tomorrow" counts for exactly these problems; a new problem shows the pop-up again. */
function snoozed(key: string, account: number) {
  try {
    const v = JSON.parse(localStorage.getItem(laterKey(account)) || "null") as { key: string; until: number } | null;
    return !!v && v.until > new Date().getTime() && key.split(",").every((k) => v.key.split(",").includes(k));
  } catch {
    return false;
  }
}

function Problems({ checks, onLeave }: { checks: Check[]; onLeave?: () => void }) {
  return (
    <ul className="space-y-3">
      {checks.map((c) => (
        <li key={c.id} className={`rounded-2xl p-4 ${c.status === "broken" ? "bg-red/10" : "bg-orange/15"}`}>
          <h3 className="text-[16px] font-semibold">{c.name}</h3>
          <p className="mt-1 text-[15px]"><b className="font-semibold">What&apos;s wrong:</b> {c.problem}</p>
          {!!c.steps?.length && (
            <>
              <p className="mt-3 text-[15px] font-semibold">What to do:</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-[15px]">{c.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            </>
          )}
          {c.fix && <Fix fix={c.fix} onLeave={onLeave} />}
        </li>
      ))}
    </ul>
  );
}

function Fix({ fix, onLeave }: { fix: NonNullable<Check["fix"]>; onLeave?: () => void }) {
  const { check } = useHealth();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if ("href" in fix) {
    const out = fix.href.startsWith("http");
    return <Link href={fix.href} target={out ? "_blank" : undefined} onClick={out ? undefined : onLeave} className="btn-primary mt-4">{fix.label}{out ? " ↗" : ""}</Link>;
  }
  return (
    <>
      <button type="button" className="btn-save mt-4" disabled={pending} onClick={() => start(async () => { setError(await fixHealth(fix.action)); await check(); })}>
        {pending ? <><span className="spinner" /> Working…</> : fix.label}
      </button>
      {error && <p className="mt-2 text-sm text-red">That didn&apos;t work: {error}</p>}
    </>
  );
}

/** Settings: every check with its result. recheck changes after saving settings, which runs the check again. */
export function HealthList({ recheck }: { recheck?: string }) {
  const { report, checking, failed, check } = useHealth();
  useEffect(() => {
    if (recheck) void Promise.resolve().then(check);
  }, [recheck, check]);
  const [open, setOpen] = useState(false);
  const bad = broken(report).length;
  const warn = warnings(report).length;
  const ok = (report?.checks || []).filter((c) => c.status === "ok").length;
  const line = checking ? "Checking…" : failed || !report ? "Couldn't check" : bad ? `${things(bad)} fixing` : warn ? `${warn} ${warn === 1 ? "thing" : "things"} to look at` : `${ok} checks passed`;
  return (
    <section className="card overflow-hidden">
      <button type="button" aria-expanded={open} aria-controls="health-checks" className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left transition active:bg-fill" onClick={() => setOpen(!open)}>
        <span className="min-w-0 flex-1"><b className="card-title">Health check</b><span className="ml-2 text-[14px] text-muted">{line[0].toLowerCase() + line.slice(1)}</span></span>
        {checking ? <span className="spinner" /> : <Mark tone={bad ? "red" : warn || failed || !report ? "orange" : "green"} />}
        <svg viewBox="0 0 24 24" className={`h-5 w-5 shrink-0 text-muted transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div id="health-checks" inert={!open} className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="border-t border-line px-5 pb-5 pt-4">
            {failed && <p className="mb-3 rounded-2xl bg-orange/15 px-4 py-3 text-sm">The check itself couldn&apos;t run. Check your internet connection and click “Check again”.</p>}
            {report && (
              <ul className="space-y-2.5">
                {report.checks.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 text-[15px]">
                    <Mark tone={c.status === "ok" ? "green" : c.status === "broken" ? "red" : c.status === "warn" ? "orange" : "grey"} />
                    <span className="min-w-0 flex-1 break-words">{c.name}</span>
                    <span className="shrink-0 text-[13px] text-muted">{c.status === "ok" ? "Works" : c.status === "broken" ? "Broken" : c.status === "warn" ? "Look at this" : "Not checked"}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] text-muted">
                {bad ? "The steps to fix this are at the top of this page. " : "Runs by itself once a day when you open the app. "}
                {report && `Last check ${clock(report.at)}.`}
              </p>
              <button type="button" className="btn btn-sm" disabled={checking} onClick={() => void check()}>{checking ? <><span className="spinner" /> Checking…</> : "Check again"}</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Mark({ tone }: { tone: "green" | "red" | "orange" | "grey" }) {
  const bg = { green: "bg-green text-on-accent", red: "bg-red text-white", orange: "bg-orange text-on-accent", grey: "bg-off" }[tone];
  return <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[13px] font-bold ${bg}`}>{tone === "green" ? "✓" : tone === "grey" ? "–" : "!"}</span>;
}
