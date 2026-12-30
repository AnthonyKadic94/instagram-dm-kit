"use client";

import { TIME_ZONE } from "@/lib/timezone";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sendLibraryItem, sendManualReply, sendNextMessage } from "../actions";
import type { NextMessage } from "@/lib/engine-continue";
import { LibraryPicker } from "@/components/library-picker";
import { attachmentType, hasButton, personal, type LibraryEntry } from "@/lib/library-items";
import { SharedCard, type SharedProfile } from "@/components/shared-card";
import { sharedItems, textParts, type SharedItem, type StoredAttachment } from "@/lib/shared";

export type ChatMessage = {
  id: number;
  direction: "in" | "out";
  text: string | null;
  payload: { buttons?: { title: string }[]; failed?: boolean; error?: string; attachments?: StoredAttachment[]; unsupported?: boolean; library?: string } | null;
  created_at: string;
};
/** A reply typed here. It is on screen at once; Instagram gets it in the background. */
type Extra = { library: string; buttons?: { title: string }[]; attachments?: StoredAttachment[] };
type Local = { key: number; text: string; extra?: Extra; at: string; status: "sending" | "sent" | "failed"; id?: number; error?: string; replaces?: number };

const time = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

type Profiles = Record<string, SharedProfile>;

export function Chat({ contactId, messages, windowOpen, upNext, username, name, profiles }: { contactId: string; messages: ChatMessage[]; windowOpen: boolean; upNext: NextMessage[]; username: string | null; name: string | null; profiles: Profiles }) {
  const [local, setLocal] = useState<Local[]>([]);
  const line = useRef<Promise<unknown>>(Promise.resolve()); // one after the other, so they arrive in the order typed
  const nextKey = useRef(1);

  const [picking, setPicking] = useState(false);

  function send(text: string, replaces?: number, replacesKey?: number, extra?: Extra) {
    const key = nextKey.current++;
    setLocal((l) => [...l.filter((m) => m.key !== replacesKey), { key, text, extra, at: new Date().toISOString(), status: "sending", replaces }]);
    const done = (patch: Partial<Local>) => setLocal((l) => l.map((m) => (m.key === key ? { ...m, ...patch } : m)));
    line.current = line.current.then(() =>
      (extra ? sendLibraryItem(contactId, extra.library, text, replaces) : sendManualReply(contactId, text, replaces)).then(
        (r) => done({ id: r.id, status: r.error ? "failed" : "sent", error: r.error }),
        () => done({ status: "failed", error: "No connection. Check your internet." }),
      ),
    );
  }

  function sendItem(item: LibraryEntry, text: string) {
    const type = item.kind === "file" && !hasButton(item) ? attachmentType(item.file) : null;
    send(text.trim(), undefined, undefined, {
      library: item.id,
      buttons: hasButton(item) ? [{ title: item.button_label }] : undefined,
      attachments: type && item.href ? [{ type, payload: { url: item.href, title: item.title } }] : undefined,
    });
  }

  // Once the saved message has loaded, it takes the place of the local copy.
  const saved = new Set(messages.map((m) => m.id));
  const mine = local.filter((m) => !m.id || !saved.has(m.id));
  const retried = new Set(local.map((m) => m.replaces));

  return (
    <>
      <div className="flex flex-1 flex-col-reverse overflow-y-auto">
        {/* column-reverse keeps the newest message in view without any script */}
        <div className="space-y-2 p-4">
          {messages.filter((m) => !retried.has(m.id)).map((m) => (
            <Bubble key={m.id} out={m.direction === "out"} text={m.text} shared={sharedItems(m)} profiles={profiles} username={username} buttons={m.payload?.buttons} note={time(m.created_at)} error={m.payload?.failed ? m.payload.error || "" : undefined} onRetry={m.payload?.error && (m.text || m.payload.library) ? () => send(m.text || "", m.id, undefined, m.payload?.library ? { library: m.payload.library, buttons: m.payload.buttons, attachments: m.payload.attachments } : undefined) : undefined} />
          ))}
          {mine.map((m) => (
            <Bubble key={`local-${m.key}`} out isNew text={m.text} buttons={m.extra?.buttons} shared={sharedItems({ text: m.text, payload: m.extra || null })} note={m.status === "sending" ? "Sending…" : time(m.at)} error={m.status === "failed" ? m.error || "" : undefined} onRetry={() => send(m.text, m.id, m.key, m.extra)} />
          ))}
          {!messages.length && !mine.length && <p className="py-10 text-center text-muted">No messages yet. {windowOpen ? "Type the first one below." : "You can write once they have sent you a message."}</p>}
        </div>
      </div>
      <UpNext contactId={contactId} list={upNext} />
      <form
        className="relative border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const field = e.currentTarget.elements.namedItem("text") as HTMLInputElement;
          const text = field.value.trim();
          if (!text) return;
          field.value = "";
          field.focus(); // keeps the phone keyboard open for the next message
          send(text);
        }}
      >
        <button type="button" aria-label="Send something from your library" title="Library" onClick={() => setPicking(true)} className="btn absolute left-5 top-1/2 h-9 w-9 -translate-y-1/2 !p-0">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <input name="text" className="input !bg-tint/80 pl-14 pr-14" placeholder={windowOpen ? "Type a reply…" : "Window closed, sending will likely fail"} autoComplete="off" enterKeyHint="send" />
        <button type="submit" aria-label="Send" onPointerDown={(e) => e.preventDefault()} className="btn-primary absolute right-5 top-1/2 h-9 w-9 -translate-y-1/2 !p-0">
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" /></svg>
        </button>
      </form>
      <LibraryPicker open={picking} onClose={() => setPicking(false)} compose={(i) => personal(i.text, { name, username })} onPick={sendItem} />
    </>
  );
}

/** Their conversation stopped: the owner can send the next message of the automation. */
function UpNext({ contactId, list }: { contactId: string; list: NextMessage[] }) {
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function send(key: string) {
    setSending(key);
    setError("");
    const r = await sendNextMessage(contactId, key).catch(() => ({ error: "No connection. Check your internet." }));
    setError(r.error || "");
    setSending(null);
  }
  if (!list.length && !error) return null;
  return (
    <div className="space-y-2 border-t border-line px-4 py-2.5">
      {list.map((m) => (
        <div key={m.key} className="flex items-center gap-3">
          <p className="min-w-0 flex-1">
            <span className="block truncate text-[12px] text-muted">{m.label ? `After “${m.label}”` : "Next message"}</span>
            <span className="private block truncate text-[14px]">{m.text.replace(/\s+/g, " ")}</span>
          </p>
          <button type="button" className="btn btn-sm shrink-0" disabled={sending !== null} onClick={() => send(m.key)}>{sending === m.key ? "Sending…" : "Send next"}</button>
        </div>
      ))}
      {error && <p role="alert" className="text-[13px] text-red">{error}</p>}
    </div>
  );
}

function Bubble({ out, text, shared = [], profiles, username, buttons, note, error, onRetry, isNew }: { out: boolean; text: string | null; shared?: SharedItem[]; profiles?: Profiles; username?: string | null; buttons?: { title: string }[]; note: string; error?: string; onRetry?: () => void; isNew?: boolean }) {
  const failed = error !== undefined;
  return (
    <div className={`flex flex-col ${out ? "items-end" : "items-start"} ${isNew ? "bubble-in" : ""}`}>
      <div className={`private max-w-[85%] whitespace-pre-wrap break-words rounded-[20px] px-3.5 py-2 text-[15px] md:max-w-[70%] ${failed ? "rounded-br-md bg-red/15 text-ink" : out ? "rounded-br-md bg-ink text-on-ink" : "rounded-bl-md bg-solid text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)]"}`}>
        {text ? textParts(text).map((p, i) => (p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">{p.text}</a> : p.text)) : null}
        {shared.length > 0 && (
          <div className={`space-y-2 ${text ? "mt-2" : "-mx-1.5"}`}>
            {shared.map((item) => <SharedCard key={item.url} item={item} profile={item.kind === "profile" ? profiles?.[item.username] : undefined} />)}
          </div>
        )}
        {!text && !shared.length && (
          <span className="text-muted">
            Instagram didn&apos;t pass this message on to the app, so it can&apos;t be shown here.
            {username && <a href={`https://ig.me/m/${username}`} target="_blank" rel="noopener noreferrer" className="mt-1 block font-medium text-ink underline underline-offset-2">Open the chat in Instagram</a>}
          </span>
        )}
        {Array.isArray(buttons) && (
          <div className="mt-2 space-y-1">
            {buttons.map((b, i) => (
              <div key={i} className={`rounded-full py-1.5 text-center text-[13px] font-medium ${out ? "bg-on-ink/15" : "bg-fill"}`}>{b.title}</div>
            ))}
          </div>
        )}
        <div className={`mt-1 text-[10px] ${out && !failed ? "text-on-ink/55" : "text-muted"}`}>{note}</div>
      </div>
      {failed && (
        <div role="alert" className="mt-1 flex max-w-[85%] flex-wrap items-center justify-end gap-2 text-[13px] text-red">
          <span>Not sent. {error}</span>
          {onRetry && <button type="button" className="btn-danger btn-sm" onClick={onRetry}>Try again</button>}
        </div>
      )}
    </div>
  );
}

/** The menu opens a copy that was loaded ahead; this fetches the newest messages right after the swipe, unless that copy is only seconds old. */
export function FreshInbox({ at }: { at: number }) {
  const router = useRouter();
  useEffect(() => {
    if (Date.now() - at < 20_000) return;
    const t = setTimeout(() => router.refresh(), 700);
    return () => clearTimeout(t);
  }, [router, at]);
  return null;
}
