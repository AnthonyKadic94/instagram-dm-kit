"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addAccount } from "@/app/(dashboard)/actions";
import { Popup } from "./popup";

const Tap = ({ children }: { children: React.ReactNode }) => <b className="inline-block rounded-lg bg-fill px-1.5 font-semibold">{children}</b>;
type Step = { title: string; todo: React.ReactNode[]; note?: React.ReactNode; link?: { text: string; href: string } };

const CHECK: Step = {
  title: "Check the Instagram account",
  todo: [
    <>In the Instagram app, open the account you want to add.</>,
    <>It has to be a business or creator account: <Tap>☰</Tap> → <Tap>Account type and tools</Tap> → <Tap>Switch to professional account</Tap></>,
    <>It has to be public: <Tap>☰</Tap> → <Tap>Account privacy</Tap> → <Tap>Private account</Tap> off.</>,
  ],
  note: "Whoever can log in to this app can then use both accounts. Turn on two-step login, in Settings under Login.",
};
const LOGIN: Step = {
  title: "Log in with that account",
  todo: [
    <>Click <Tap>Connect the account</Tap> below. Meta opens.</>,
    <>Log in, and choose the business portfolio of the new account.</>,
    <>Tick only the new account. Skip the ad account, and keep all permissions on.</>,
  ],
  note: "After that you come back here by yourself.",
};
const META: Step[] = [
  {
    title: "Open your app at Meta",
    todo: [
      <>Open Meta with the button below, and click your app.</>,
      <>In the menu on the left, click <Tap>Use cases</Tap></>,
      <>Next to “Manage messaging &amp; content on Instagram”, click <Tap>Customize</Tap></>,
      <>Click <Tap>API setup with Unified login</Tap></>,
    ],
    note: "This is easiest on a laptop. Leave this window open.",
    link: { text: "Open Meta", href: "https://developers.facebook.com/apps/" },
  },
  {
    title: "Add the account there",
    todo: [
      <>Under “2. Generate access tokens”, click <Tap>Add account</Tap>. Do you see <Tap>Continue</Tap>? Click it.</>,
      <>Meta shows “Add people to your app”. Choose the last one, <Tap>Instagram Tester</Tap></>,
      <>Type the username of the new account, and click it in the list.</>,
      <>Click <Tap>Add</Tap></>,
    ],
    note: "Does Instagram ask you to log in instead? Log in with the new account, and click Allow. If the account is then in the list at Meta, skip the next step.",
  },
  {
    title: "Accept the invite",
    todo: [
      <>Open Instagram with the button below, and log in with the new account.</>,
      <>Click <Tap>More</Tap> → <Tap>Settings</Tap> → <Tap>App website permissions</Tap> → <Tap>Apps and websites</Tap></>,
      <>Click <Tap>Tester invites</Tap>, and next to your app <Tap>Accept</Tap></>,
      <>Go back to “API setup with Unified login” at Meta, and reload the page. The new account is now in the list.</>,
    ],
    note: "Do this in the browser on a laptop. The Instagram app on your phone doesn't show the invite.",
    link: { text: "Open Instagram", href: "https://www.instagram.com/" },
  },
  {
    title: "Copy the code",
    todo: [
      <>In the row of the new account, click <Tap>Generate token</Tap></>,
      <>Go through the login. Tick only the new account, and keep all permissions on.</>,
      <>Copy the long code that starts with EAA. Meta shows it only once.</>,
    ],
  },
  { title: "Paste the code here", todo: [] },
];

/** Settings > Instagram accounts > Add account: one step at a time. `login` = the button to Meta's login window works in this app. */
export function AddAccount({ login, added }: { login: boolean; /** Just back from Meta: the name of the new account. */ added: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(added !== null);
  const [at, setAt] = useState(0);
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id?: number; name: string; problem?: string } | null>(added !== null ? { name: added } : null);
  const [busy, start] = useTransition();
  const steps = login ? [CHECK, LOGIN] : [CHECK, ...META];
  const step = steps[at], last = at === steps.length - 1, paste = last && !login;

  const close = () => {
    if (busy) return;
    setOpen(false);
    if (done) router.replace("/settings", { scroll: false }); // the new account in the list, and this doesn't open again after a reload
  };
  const save = () => start(async () => {
    setError(null);
    const r = await addAccount(token).catch(() => ({ error: "No connection. Check your internet." }));
    if ("error" in r) return setError(r.error);
    setToken("");
    setDone(r);
  });
  const begin = () => { setDone(null); setError(null); setAt(0); setOpen(true); };

  const list = (todo: React.ReactNode[]) => (
    <ol className="space-y-3 text-[15px]">
      {todo.map((t, i) => (
        <li key={i} className="flex gap-3">
          <span className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-fill text-[13px] font-semibold">{i + 1}</span>
          <span className="min-w-0 leading-7">{t}</span>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <button type="button" className="btn-primary" onClick={begin}>Add account</button>
      {done ? (
        <Popup open={open} onCancel={close} title={`${done.name ? `@${done.name}` : "The account"} is added`} text="One last thing, so it can send DMs. Do this on your phone: instagram.com on a laptop doesn't have this switch."
          body={
            <>
              {list([
                <>Open the Instagram app, and switch to the new account.</>,
                <>On its profile, tap <Tap>☰</Tap> → <Tap>Messages and story replies</Tap> → <Tap>Message controls</Tap></>,
                <>Under “Connected tools”, turn on <Tap>Allow access to messages</Tap>. Can&apos;t find it? Search for it at the top of the settings.</>,
              ])}
              {done.problem && <p role="alert" className="mt-4 rounded-2xl bg-orange/15 px-4 py-3 text-sm">Instagram doesn&apos;t send its comments to this app yet. Open the account, and click “Subscribe account to webhooks” in Settings → Instagram. ({done.problem})</p>}
            </>
          }>
          {/* From the login window you are in the new account already. */}
          {done.id ? <button type="button" className="btn-primary" onClick={() => location.assign(`/api/account?to=${done.id}&next=/settings`)}>Done, open this account</button>
            : <button type="button" className="btn-primary" onClick={close}>Done</button>}
        </Popup>
      ) : (
        <Popup open={open} onCancel={close} title={step.title} text={`Step ${at + 1} of ${steps.length}`}
          body={
            <div key={at} className="fade-in">
              <div aria-hidden className="mb-5 flex gap-1.5">{steps.map((s, i) => <i key={s.title} className={`h-1 flex-1 rounded-full transition-colors ${i <= at ? "bg-ink" : "bg-fill"}`} />)}</div>
              {paste ? (
                <form id="add-account" onSubmit={(e) => { e.preventDefault(); save(); }}>
                  <label className="label" htmlFor="new-token">Code from Meta</label>
                  <input id="new-token" type="password" autoComplete="off" className="input font-mono" placeholder="EAA…" value={token} onChange={(e) => setToken(e.target.value)} />
                  <p className="mt-3 text-[13px] text-muted">The app checks it with Instagram first. Paste it only here, never in a chat.</p>
                </form>
              ) : list(step.todo)}
              {step.note && <p className="mt-4 rounded-2xl bg-fill px-4 py-3 text-[13px] text-muted">{step.note}</p>}
              {step.link && <a href={step.link.href} target="_blank" rel="noreferrer" className="btn mt-4">{step.link.text} ↗</a>}
              {error && <p role="alert" className="mt-4 rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">Not added: {error}</p>}
            </div>
          }>
          {paste ? <button type="submit" form="add-account" className="btn-primary" disabled={busy || !token.trim()}>{busy ? <><span className="spinner" /> Checking…</> : "Add this account"}</button>
            : last ? <button type="button" className="btn-primary" onClick={() => location.assign("/api/meta/connect?add=1")}>Connect the account</button>
            : <button type="button" className="btn-primary" onClick={() => setAt(at + 1)}>Next</button>}
          <button type="button" className="btn" disabled={busy} onClick={() => (at ? setAt(at - 1) : close())}>{at ? "Back" : "Cancel"}</button>
        </Popup>
      )}
    </>
  );
}
