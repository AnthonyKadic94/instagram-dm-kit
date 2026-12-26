"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import john from "./john-doe.jpg";
import { fill as fillIn, personVars } from "@/lib/variables";
import { afterChoice, buttonAction, choices, firstDm, hasLink, pathChoices, splits, stepsAfter, textLimit, textSize, type Automation, type Step } from "@/lib/types";
import { Private } from "@/components/private";
import { Segmented } from "@/components/segmented";
import { answersUntil, buttonsOf, PERSON, play, type Answer, type Button, type Item } from "./play";

// The example person (PERSON) doesn't exist: his face is made with AI.

const go = (label: string): Button => ({ label, answer: { do: "go" } });
const no = (label: string): Button => ({ label, answer: { do: "no" } });
const link = (label: string, step: number): Button => ({ label, answer: { do: "link", step } });

/** The whole conversation at once, as you see it in your own Instagram: someone who says yes to everything. */
function conversation(a: Automation, host: (url: string | null) => string, follower: boolean): Item[] {
  const out: Item[] = [];
  const comment = a.trigger_type === "comment";
  const note = (text: string) => out.push({ kind: "note", text });
  /** Only one path fits in one chat: the first. The other buttons are there to tap. */
  const others = (s: Step) => {
    const rest = pathChoices(s).slice(1).map((c) => `“${c.label || "Button"}”`);
    if (rest.length) note(`Tap ${rest.join(" or ")} above to see the other ${rest.length === 1 ? "path" : "paths"}`);
  };
  /** Nobody answered yet, so the next message has to wait for a reply. */
  const alone = (i: number) => { const first = firstDm(a, i); return first === "yes" || (first === "maybe" && follower); };
  const way = (s: Step) => (s.type === "follow_gate" ? (follower ? "old" : "new") : pathChoices(s)[0]?.key);
  for (let i = 0; i < a.steps.length; i = afterChoice(a.steps, i, way(a.steps[i]))) {
    const s: Step = a.steps[i];
    const later = stepsAfter(a.steps, i);
    const last = !later.length;
    const vars: Record<string, string> = {
      ...personVars(PERSON),
      email: PERSON.email,
      resource_title: a.resource_title || "the resource",
      resource_url: a.resource_url || "",
    };
    const fill = (t: string) => fillIn(t, vars);
    const say = (text: string, buttons?: Button[], chips?: Button[]) => out.push({ kind: "mine", step: i, text: fill(text), buttons, chips });

    // After a comment Instagram only gives the username (see vars() in engine.ts); the name comes once they answer.
    const newPerson = comment && i === 0 && "text" in s && /\{((first|last)_)?name\}/i.test(s.text);

    if (s.type === "opening_dm" || s.type === "message") {
      const list = choices(s);
      if (s.type === "opening_dm" && !comment && list.length === 1 && list[0].action === "next") continue; // skipped: they already wrote to us
      const fits = textSize(s.text, true) <= textLimit(true); // too long for buttons: same as the switch in the editor
      const buttons = fits ? buttonsOf(s, i).map((b) => ({ ...b, label: b.label || "Button" })) : [];
      say(s.text, buttons.length ? buttons : undefined);
      if (newPerson) note(/\{(first_)?name\}/i.test(s.text) ? "Someone new sees their username instead of their name" : "For someone new the last name stays empty");
      for (const b of buttons) if (b.answer.do === "link") note(`“${b.label}” opens ${host(list.find((c) => c.key === (b.answer as { key?: string }).key)?.link_url || a.resource_url || null)}`);
      if (last) continue;
      const tap = buttons.find((b) => b.answer.do !== "link");
      if (tap) note(`They tap “${tap.label}”`);
      else if (alone(i)) note("As soon as they reply");
      others(s);
    } else if (s.type === "deliver") {
      say(s.text, a.resource_url ? [link(s.button_label || "Button", i)] : undefined);
      if (a.resource_url) note(`“${s.button_label || "Button"}” opens ${host(a.resource_url)}`);
      if (alone(i) && !last) note("As soon as they reply");
    } else if (s.type === "follow_gate") {
      if (follower) {
        note("Follow check skipped: they already follow you");
        if (comment && i === 0) note("Never messaged you before? Then they do get it: Instagram can't tell us yet");
        continue;
      }
      note("Only if they don't follow you yet");
      say(s.text, [{ label: s.profile_button_label, answer: { do: "follow" } }, go(s.confirm_button_label)]);
      note(`They follow you and tap “${s.confirm_button_label}”`);
    } else if (s.type === "ask_email") {
      say(s.text, undefined, s.allow_skip ? [no(s.skip_label)] : undefined);
      out.push({ kind: "theirs", text: PERSON.email });
      if (s.confirm_text) say(s.confirm_text);
    } else if (s.type === "newsletter_optin") {
      say(s.text, [go(s.yes_label), no(s.no_label)]);
      out.push({ kind: "theirs", text: s.yes_label });
      if (splits(s)) { if (s.yes_reply && !stepsAfter(a.steps, i, "yes").some((x) => x.type === "ask_email")) say(s.yes_reply); others(s); }
      else if (later.some((x) => x.type === "ask_email")) note(`“${s.no_label}” skips the email${later.some(hasLink) ? " and gets the link" : ""}`);
      else if (s.yes_reply) say(s.yes_reply);
    } else if (s.type === "delay") {
      note(s.seconds < 60 ? `${s.seconds} second${s.seconds === 1 ? "" : "s"} later` : `${+(s.seconds / 60).toFixed(1)} min later`);
    }
  }
  return out;
}

/** A line between the messages. With "Hide sensitive data" on, only the site of a link shows; its eye shows the rest. */
function Note({ text }: { text: string }) {
  const opens = text.lastIndexOf(" opens "), at = opens < 0 ? -1 : text.indexOf("/", opens);
  return at < 0 ? text : <>{text.slice(0, at)}<Private>{text.slice(at)}</Private></>;
}

/** The whole link, so it is clear which page opens. */
const site = (url: string | null) => url?.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "") || "your link (not filled in yet)";

/**
 * iPhone 17 Pro, in points (1 pt = 1 px here). Screen: 2622 x 1206 pixels at 3x = 874 x 402.
 * Body: 150.0 x 71.9 mm, and the screen is 144.8 x 66.6 mm, so the edge around it is 2.6 mm = 16 pt.
 */
const PHONE = { width: 402, height: 874, edge: 16, corner: 62 };
const BODY = { width: PHONE.width + 2 * PHONE.edge, height: PHONE.height + 2 * PHONE.edge };

const line = (d: string, size = 24, width = 1.9) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/**
 * Instagram chat on a full-size iPhone 17 Pro. The layout is always 402 pt wide, so lines break where they break on the
 * phone; on a narrower screen the whole phone is scaled down as one picture. Longer chats scroll inside the phone.
 */
export function ChatPreview({ a, names, keyword }: { a: Automation; names: Record<string, string>; keyword: string }) {
  const host = (url: string | null) => (url && names[url] ? `“${names[url]}” (${site(url)})` : site(url));
  const [follower, setFollower] = useState(false);
  const checks = a.steps.some((s) => s.type === "follow_gate");
  const follows = checks && follower;
  // What John did so far; null = the whole conversation is shown. Other steps make another conversation, so then it starts again.
  const flow = JSON.stringify([a.trigger_type, a.steps.map((s) => [s.id, s.in, s.type, buttonAction(s), pathChoices(s).map((c) => c.key)])]);
  const [tried, setTried] = useState<{ flow: string; answers: Answer[] } | null>(null);
  const answers = tried && (tried.flow === flow ? tried.answers : []);
  const played = answers && play(a, follows, answers, host, keyword);
  const items = played ? played.items : conversation(a, host, follows);
  const tryIt = (list: Answer[]) => setTried({ flow, answers: list });
  const tap = (m: Item, b: Button) => m.kind === "mine" && tryIt([...(answers ?? answersUntil(a, follows, m.step ?? 0)), b.answer]);
  /** A button of an earlier message does nothing any more, just like in Instagram. Links always open. */
  const works = (m: Item, b: Button) => !played || b.answer.do === "link" || (m.kind === "mine" && m.step === played.waiting?.step);
  const [draft, setDraft] = useState("");
  const example = played?.waiting?.for === "email" ? PERSON.email : "Yes!";
  const send = (text: string) => {
    if (!text.trim() || !answers) return;
    setDraft("");
    tryIt([...answers, { do: "text", text: text.trim() }]);
  };
  // Only typing brings the conversation further here: there is no button for it.
  const lastMine = items.findLast((m) => m.kind === "mine");
  const mustType = !!played?.waiting && lastMine?.kind === "mine" && !lastMine.buttons?.some((b) => b.answer.do !== "link");
  const chat = useRef<HTMLDivElement>(null);
  const count = played ? items.length : -1;
  useEffect(() => {
    const el = chat.current;
    if (el) el.scrollTop = count < 0 ? 0 : el.scrollHeight; // always the newest message in view
  }, [count]);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Next to the messages the phone stays in view, so there it also has to fit in height, with the title above and the buttons underneath.
    const tall = () => (matchMedia("(min-width: 64rem)").matches ? Math.max(0.5, (innerHeight - (checks ? 210 : 158)) / BODY.height) : 1);
    const fit = () => setScale(Math.min(1, el.clientWidth / BODY.width, tall()));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    addEventListener("resize", fit);
    return () => { watch.disconnect(); removeEventListener("resize", fit); };
  }, [checks]);

  const avatar = (size: number) => <img src={john.src} alt="" loading="lazy" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />;
  return (
    <section className="min-w-0 self-start lg:sticky lg:top-6">
      <h2 className="card-title mb-4 text-center">Preview on iPhone</h2>
      <div ref={box} className="overflow-hidden" style={{ height: BODY.height * scale }}>
        <div className="relative left-1/2 bg-[#1b1c1f]" style={{ width: BODY.width, height: BODY.height, padding: PHONE.edge, borderRadius: PHONE.corner + PHONE.edge, marginLeft: -BODY.width / 2, transform: `scale(${scale})`, transformOrigin: "top center", boxShadow: "inset 0 0 0 3px #6f7177, inset 0 0 0 5px #2b2c30" }}>
          <div data-testid="screen" className="relative flex flex-col overflow-hidden bg-white text-black" style={{ width: PHONE.width, height: PHONE.height, borderRadius: PHONE.corner, fontFamily: '-apple-system, "SF Pro Text", system-ui, sans-serif', letterSpacing: "-0.016em", colorScheme: "light" }}>
            {/* status bar with the Dynamic Island */}
            <div className="relative flex h-[62px] shrink-0 items-center justify-between pl-[52px] pr-[34px] pt-[6px] text-[17px] font-semibold" aria-hidden>
              <span>9:41</span>
              <span className="absolute left-1/2 top-[14px] h-[37px] w-[126px] -translate-x-1/2 rounded-full bg-black" />
              <span className="flex items-center gap-[6px]">
                <svg width="19" height="12" viewBox="0 0 19 12" fill="currentColor"><rect y="8" width="3" height="4" rx="1" /><rect x="5.2" y="5.5" width="3" height="6.5" rx="1" /><rect x="10.4" y="3" width="3" height="9" rx="1" /><rect x="15.6" width="3" height="12" rx="1" /></svg>
                <svg width="17" height="12" viewBox="0 0 17 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M1.5 4a10 10 0 0 1 14 0M4 7a6.4 6.4 0 0 1 9 0" /><circle cx="8.5" cy="10.2" r=".8" fill="currentColor" /></svg>
                <svg width="27" height="13" viewBox="0 0 27 13" fill="none"><rect x=".5" y=".5" width="23" height="12" rx="3.8" stroke="currentColor" opacity=".4" /><rect x="2" y="2" width="20" height="9" rx="2.5" fill="currentColor" /><path d="M25 4.5v4a2.2 2.2 0 0 0 0-4z" fill="currentColor" opacity=".5" /></svg>
              </span>
            </div>
            {/* Instagram's chat header */}
            <div className="flex h-[52px] shrink-0 items-center gap-3 border-b border-black/[0.07] px-3">
              {line("M15 4l-8 8 8 8", 26, 2.1)}
              {avatar(32)}
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[16px] font-semibold">{PERSON.name}</span>
                <span className="block truncate text-[12px] text-[#737373]">{PERSON.username}</span>
              </span>
              {line("M5 4h4l1.6 4.4-2.4 1.7a12 12 0 0 0 5.7 5.7l1.7-2.4L20 15v4a1.6 1.6 0 0 1-1.7 1.6A15.4 15.4 0 0 1 3.4 5.7 1.6 1.6 0 0 1 5 4z", 25)}
              {line("M3 7.5A2.5 2.5 0 0 1 5.5 5h8A2.5 2.5 0 0 1 16 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 3 16.5zM16 10.5l5-3v9l-5-3", 27)}
            </div>
            <div ref={chat} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="chat" tabIndex={0} aria-label="Example chat">
              <div className="flex flex-col items-center px-6 pb-5 pt-6 text-center">
                {avatar(96)}
                <span className="mt-3 text-[20px] font-semibold leading-tight">{PERSON.name}</span>
                <span className="mt-0.5 text-[14px] text-[#737373]">{PERSON.username} · Instagram</span>
                <span className="mt-3 rounded-[8px] bg-[#efefef] px-4 py-[7px] text-[14px] font-semibold">View profile</span>
              </div>
              <p className="pb-3 text-center text-[12px] text-[#737373]">Today 9:41</p>
              <div className="flex flex-col gap-2 px-3 pb-4" aria-live={played ? "polite" : undefined}>
                {items.map((m, i) =>
                  m.kind === "note" ? (
                    <p key={i} className="mx-auto max-w-[300px] py-1.5 [overflow-wrap:anywhere] text-center text-[12px] text-[#8e8e8e]"><Note text={m.text} /></p>
                  ) : m.kind === "theirs" ? (
                    <div key={i} className="flex items-end gap-2">
                      {avatar(28)}
                      <div className="max-w-[268px] rounded-[18px] bg-[#efefef] px-3 py-2 text-[15px] leading-[20px] [overflow-wrap:anywhere]">{m.text}</div>
                    </div>
                  ) : (
                    <div key={i} className="flex flex-col items-end">
                      <div className="max-w-[268px] rounded-[18px] bg-[#7c3aed] px-3 py-2 text-[15px] leading-[20px] text-white">
                        <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text || " "}</div>
                        {m.buttons?.map((b, j) => (
                          <button key={j} type="button" disabled={!works(m, b)} onClick={() => tap(m, b)} className="mt-2 block w-full min-w-[200px] cursor-pointer rounded-[10px] bg-white px-3 py-2 text-center font-semibold text-black transition first-of-type:mt-3 hover:bg-white/85 active:scale-[0.97] disabled:cursor-default disabled:bg-white/60 disabled:active:scale-100">{b.label}</button>
                        ))}
                      </div>
                      {m.chips && (
                        <div className="mt-2 flex flex-wrap gap-2 self-start pl-9">
                          {m.chips.map((c, j) => <button key={j} type="button" disabled={!works(m, c)} onClick={() => tap(m, c)} className="cursor-pointer rounded-full border border-[#dbdbdb] px-3.5 py-1.5 text-[15px] font-medium transition hover:bg-black/5 active:scale-[0.97] disabled:cursor-default disabled:opacity-50">{c.label}</button>)}
                        </div>
                      )}
                    </div>
                  ),
                )}
                {mustType && <button type="button" onClick={() => send(example)} className="ml-9 cursor-pointer self-start rounded-full border border-dashed border-[#8e8e8e] px-3.5 py-1.5 text-[15px] font-medium transition hover:bg-black/5 active:scale-[0.97]">Reply “{example}”</button>}
              </div>
            </div>
            {/* message bar and the home indicator. While trying it out, you type there as John. */}
            {played ? (
              <form className="shrink-0 px-3 pt-1.5" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
                <div className="flex h-[44px] items-center gap-2 rounded-full bg-[#efefef] pl-4 pr-[5px]">
                  <input aria-label="Reply as John" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} placeholder="Reply as John…" className="min-w-0 flex-1 bg-transparent text-[16px] text-black outline-none placeholder:text-[#737373]" />
                  <button type="submit" disabled={!draft.trim()} className="h-[34px] shrink-0 cursor-pointer rounded-full bg-[#7c3aed] px-4 text-[15px] font-semibold text-white disabled:cursor-default disabled:opacity-40">Send</button>
                </div>
                <div className="flex h-[34px] items-end justify-center pb-2" aria-hidden><span className="h-[5px] w-[139px] rounded-full bg-black" /></div>
              </form>
            ) : <div className="shrink-0 px-3 pt-1.5" aria-hidden>
              <div className="flex h-[44px] items-center gap-3 rounded-full bg-[#efefef] pl-[5px] pr-3.5">
                <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-[#7c3aed] text-white">{line("M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5zM12 15.200a3 3 0 1 0 0-6 3 3 0 0 0 0 6", 20)}</span>
                <span className="flex-1 text-[16px] text-[#737373]">Message…</span>
                {line("M12 15a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zM6 12a6 6 0 0 0 12 0M12 18v3")}
                {line("M5 4h14v16H5zM5 16l4.500-4.500L16 18M15.500 9h.01")}
                {line("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 14.500a4.500 4.500 0 0 0 7 0M9 9.500h.01M15 9.500h.01")}
              </div>
              <div className="flex h-[34px] items-end justify-center pb-2"><span className="h-[5px] w-[139px] rounded-full bg-black" /></div>
            </div>}
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-col items-center gap-3">
        {checks && (
          <div className="flex items-center gap-2.5 text-[14px] font-medium">
            Already follows you?
            <Segmented small label="Already follows you?" value={follower ? "yes" : "no"} onChange={(v) => { setFollower(v === "yes"); if (tried) tryIt([]); }} options={[{ id: "no", label: "No" }, { id: "yes", label: "Yes" }]} />
          </div>
        )}
        {played ? (
          <div className="flex gap-2">
            <button type="button" className="btn btn-sm" disabled={!answers?.length} onClick={() => tryIt([])}>Start again</button>
            <button type="button" className="btn btn-sm" onClick={() => setTried(null)}>Show whole chat</button>
          </div>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => tryIt([])}>▶ Try it as John</button>
        )}
      </div>
    </section>
  );
}
