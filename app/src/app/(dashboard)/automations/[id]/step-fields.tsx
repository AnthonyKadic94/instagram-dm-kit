"use client";

import { useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { buttonAction, buttonLink, BUTTONS_MAX, splits, textLimit, textSize, type Automation, type MoreButton, type Step } from "@/lib/types";
import { unknownVars } from "@/lib/variables";
import type { LibraryEntry } from "@/lib/library-items";
import { ButtonText } from "@/components/button-text";
import { Private } from "@/components/private";
import { Segmented } from "@/components/segmented";
import { LibraryLink } from "./library-link";
import { Variables, type Variable } from "./variables";

import { addButton, setButton, type WithButtons } from "./paths";
import { buttonTooLong, STEP_INFO } from "./steps";

/** The message, about as wide as in the chat, with its button next to it. Below each other when there is no room. */
const SideBySide = ({ children }: { children: ReactNode }) => (
  <div className="@container"><div className="grid gap-4 @xl:grid-cols-2">{children}</div></div>
);

/** The grey card next to the message: starts where the message box starts, not at its label. */
const Beside = ({ children }: { children: ReactNode }) => (
  <div className="min-w-0"><span aria-hidden className="label invisible hidden @xl:block">&nbsp;</span>{children}</div>
);

/** The fields of one step. */
export function StepFields({ variables, step, a, next, nextNumber, showEmail, ownsLink, asksEmail, linkLater, items, onItem, onLink, onChange, onRemoveButton }: { variables: Variable[]; step: Step; a: Automation; next?: Step; nextNumber: number; showEmail: boolean; ownsLink: boolean; asksEmail: boolean; linkLater: boolean; items: LibraryEntry[]; onItem: (i: LibraryEntry) => void; onLink: (v: string) => void; onChange: (p: Partial<Step>) => void; /** Also asks about the messages below that button. */ onRemoveButton: (key: string) => void }) {
  const wrong = unknownVars(Object.entries(step).filter(([k, v]) => typeof v === "string" && /text$|reply$/.test(k)).map(([, v]) => v).join("\n"));
  const typos = !!wrong.length && <p role="status" className="text-[13px] text-red">{wrong.join(", ")} {wrong.length === 1 ? "isn't a variable, so it is" : "aren't variables, so they are"} left out. Pick one below.</p>;
  /** Big message box with a live count. Never blocks or changes what is typed (so undo always works); over the limit it turns red. */
  const message = (withButton: boolean) => {
    const value = (step as { text: string }).text;
    const max = textLimit(withButton);
    const used = textSize(value, withButton);
    const over = used > max;
    return (
      <div className="flex min-w-0 flex-col gap-2">
      <label className="flex min-w-0 grow flex-col">
        <span className="label flex justify-between gap-3">
          Message
          <span className={`num ${over ? "font-bold text-red" : ""}`}>{used} / {max}</span>
        </span>
        <textarea data-fill className={`input textarea-tall grow !min-h-44 ${over ? "!border-red" : ""}`} aria-invalid={over} value={value} placeholder="Write your message…" onChange={(e) => onChange({ text: e.target.value } as Partial<Step>)} />
      </label>
      {typos}
      <Variables options={variables} />
      </div>
    );
  };
  const linkNote = (url: string | null) => (url && items.some((i) => i.href === url) ? <>Opens <span className="font-medium text-ink">{items.find((i) => i.href === url)!.title}</span> from your library</> : url ? <>Opens <Private className="break-all font-medium text-ink">{url.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 60)}{url.length > 75 ? "…" : ""}</Private></> : showEmail ? "No link yet: add it in part 2." : "No link yet.");
  const action = buttonAction(step);
  const label = (step.type === "message" ? step.link_label : step.type === "opening_dm" ? step.button_label : "") || "";
  /** Only what the link box above it doesn't already show. */
  const noteBelow = (url: string | null) => {
    const own = (step as { link_url?: string }).link_url;
    const box = step.type !== "deliver" || !showEmail;
    const titled = items.some((i) => i.href === url);
    return box && (own || !titled || step.type === "deliver" || (ownsLink && own === undefined)) ? null : linkNote(url);
  };
  /** The link behind the button. Direct flow: the first link button (and "Send the link") holds the automation's link itself. */
  const linkField = () => {
    const own = (step as { link_url?: string }).link_url;
    const main = !showEmail && (step.type === "deliver" || (ownsLink && own === undefined));
    if (step.type === "deliver" && !main) return null; // email flow: comes from part 2
    return (
      <div>
        <span className="label">{main || (ownsLink && !showEmail) ? "Link to open" : `Other link (leave empty to use the ${showEmail ? "link from part 2" : "same link as above"})`}</span>
        <LibraryLink
          className="input !bg-tint/80"
          placeholder={(!main && !items.some((i) => i.href === a.resource_url) && a.resource_url) || "https://…"}
          value={(main ? a.resource_url : own) || ""}
          items={items}
          onItem={onItem}
          onChange={(v, item) => {
            if (main) onLink(v);
            const patch: Record<string, unknown> = main ? {} : { link_url: v };
            const key = step.type === "message" ? "link_label" : "button_label";
            const now = (step as Record<string, unknown>)[key];
            if (item && (!now || now === "Open it")) patch[key] = item.button_label;
            if (Object.keys(patch).length) onChange(patch as Partial<Step>);
          }}
        />
      </div>
    );
  };
  const lastAction = useRef<"next" | "link">(action === "next" ? "next" : "link");
  // Too much text for a button: the switch slides off by itself, and back on once the text fits again.
  const tooLong = buttonTooLong(step);
  const shown = action !== "none" && !tooLong;
  const more = step.type === "opening_dm" || step.type === "message" ? step.more_buttons ?? [] : [];
  const setMore = (key: string, patch: Partial<MoreButton>) => onChange({ more_buttons: setButton(step as WithButtons, key, patch).more_buttons } as Partial<Step>);
  const head = (n: number, key: string) => (
    <div className="flex items-center justify-between text-[14px] font-semibold">
      Button {n}
      <button type="button" aria-label={`Remove button ${n}`} className="btn-danger h-8 w-8 !p-0" onClick={() => onRemoveButton(key)}>✕</button>
    </div>
  );
  /** Switch: button on/off. Only when on: the text on it, and what a tap does. */
  const button = (labelKey: "button_label" | "link_label") => (
    <div className="inset p-4">
      <label className="flex cursor-pointer items-center justify-between gap-3 text-[15px] font-medium">
        <span>
          {more.length ? "Buttons" : "Add a button"}
          {tooLong && <span className="block text-[13px] font-normal text-muted">Off: the text is over {textLimit(true)} characters. It turns back on when you shorten it.</span>}
        </span>
        <input type="checkbox" role="switch" className="switch" checked={shown} onChange={(e) => {
          if (tooLong) return;
          if (action !== "none") lastAction.current = action;
          onChange({ button_action: e.target.checked ? lastAction.current : "none" } as Partial<Step>);
        }} />
      </label>
      <AnimatePresence initial={false}>
        {shown && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ height: { type: "spring", stiffness: 260, damping: 30 }, opacity: { duration: 0.2 } }} className="overflow-hidden">
            <div className="space-y-4 pt-4">
              {more.length > 0 && head(1, "a")}
              <ButtonText label="Text on the button" className="!bg-tint/80" placeholder={action === "link" ? "🤖 AI agent guide" : "Send it to me"} value={label} onChange={(v) => onChange({ [labelKey]: v } as Partial<Step>)} />
              <div>
                <div className="label">When they tap it</div>
                <Segmented small label="When they tap the button" value={action} onChange={(v) => onChange({ button_action: v } as Partial<Step>)} options={[{ id: "link", label: "Open a link" }, { id: "next", label: "Send the next message" }]} />
              </div>
              {action === "link" && linkField()}
              {(action !== "link" || noteBelow(buttonLink(step, a))) && <p className="text-[13px] text-muted">
                {action === "link" ? noteBelow(buttonLink(step, a)) : splits(step) ? "Has its own messages, below this card." : next ? <>Continues with <span className="font-medium text-ink">{nextNumber}. {STEP_INFO[next.type].label}</span></> : "There is no next message yet."}
              </p>}
              {more.map((b, n) => (
                <div key={b.key} className="space-y-4 border-t border-ink/10 pt-4">
                  {head(n + 2, b.key)}
                  <ButtonText label="Text on the button" className="!bg-tint/80" placeholder="No thanks" value={b.label} onChange={(v) => setMore(b.key, { label: v })} />
                  <div>
                    <div className="label">When they tap it</div>
                    <Segmented small label={`When they tap button ${n + 2}`} value={b.action} onChange={(v) => setMore(b.key, { action: v })} options={[{ id: "link", label: "Open a link" }, { id: "next", label: "Send the next message" }]} />
                  </div>
                  {b.action === "link" ? (
                    <div>
                      <span className="label">Link to open{a.resource_url ? " (empty = the same link as above)" : ""}</span>
                      <LibraryLink className="input !bg-tint/80" placeholder={a.resource_url || "https://…"} value={b.link_url || ""} items={items} onItem={onItem} onChange={(v, item) => setMore(b.key, { link_url: v, ...(item && !b.label ? { label: item.button_label } : {}) })} />
                    </div>
                  ) : splits(step) && <p className="text-[13px] text-muted">Has its own messages, below this card.</p>}
                </div>
              ))}
              {more.length < BUTTONS_MAX - 1 && <button type="button" className="btn btn-sm bg-tint/80" onClick={() => onChange({ more_buttons: addButton(step as WithButtons).more_buttons } as Partial<Step>)}>+ Add another button</button>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
  const buttonText = (key: string, label: string) => <ButtonText label={label} value={((step as Record<string, unknown>)[key] as string) || ""} onChange={(v) => onChange({ [key]: v } as Partial<Step>)} />;
  const text = (key: string, label: string, rows = 4) => (
    <div>
      <label className="label">{label}</label>
      {rows > 1 ? (
        <textarea data-fill className="input" rows={rows} value={(step as Record<string, unknown>)[key] as string} onChange={(e) => onChange({ [key]: e.target.value } as Partial<Step>)} />
      ) : (
        <input data-fill={key === "tag" ? undefined : ""} className="input" value={((step as Record<string, unknown>)[key] as string) || ""} onChange={(e) => onChange({ [key]: e.target.value } as Partial<Step>)} />
      )}
    </div>
  );
  switch (step.type) {
    case "opening_dm":
      return (
        <SideBySide>
          {message(action !== "none")}
          <Beside>{button("button_label")}</Beside>
        </SideBySide>
      );
    case "follow_gate":
      return (
        <div className="@container"><div className="grid gap-3 @xl:grid-cols-2">
          {text("text", "Message when not following")}
          {text("still_not_following_text", "Message when they tap but still don't follow")}
          {buttonText("profile_button_label", "Profile button")}
          {buttonText("confirm_button_label", "Re-check button")}
          <label className="inset flex cursor-pointer items-center justify-between gap-3 p-4 text-[15px] font-medium @xl:col-span-2">
            <span>Other messages for new followers<span className="block text-[13px] font-normal text-muted">Someone who just followed you gets different messages than someone who already did.</span></span>
            <input type="checkbox" role="switch" className="switch" checked={!!step.split} onChange={(e) => onChange({ split: e.target.checked })} />
          </label>
          <div className="space-y-2 @xl:col-span-2">{typos}<Variables options={variables} /></div>
        </div></div>
      );
    case "ask_email":
      return (
        <div className="@container"><div className="grid gap-3 @xl:grid-cols-2">
          {text("text", "Question")}
          {text("invalid_text", "If the email is invalid")}
          {text("confirm_text", "After a valid email", 1)}
          <div className="flex items-end gap-3">
            <label className="flex h-11 items-center gap-3 text-[15px]">
              <input type="checkbox" role="switch" className="switch" checked={step.allow_skip} onChange={(e) => onChange({ allow_skip: e.target.checked })} /> Allow skip
            </label>
            {step.allow_skip && <div className="flex-1">{buttonText("skip_label", "Skip button")}</div>}
          </div>
          <div className="space-y-2 @xl:col-span-2">{typos}<Variables options={variables} /></div>
        </div></div>
      );
    case "deliver":
      return (
        <SideBySide>
          {message(true)}
          <Beside>
          <div className="inset space-y-4 p-4">
            <ButtonText label="Text on the button" className="!bg-tint/80" value={step.button_label} onChange={(button_label) => onChange({ button_label })} />
            {linkField()}
            {noteBelow(a.resource_url || null) && <p className="text-[13px] text-muted">{noteBelow(a.resource_url || null)}</p>}
          </div>
          </Beside>
        </SideBySide>
      );
    case "newsletter_optin":
      return (
        <SideBySide>
          {message(true)}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">{buttonText("yes_label", "Yes button")}{buttonText("no_label", "No button")}</div>
            {text("no_reply", "Reply after No", 1)}
            <label className="inset flex cursor-pointer items-center justify-between gap-3 p-4 text-[15px] font-medium">
              <span>Own messages for each answer<span className="block text-[13px] font-normal text-muted">Yes and No each get their own next messages.</span></span>
              <input type="checkbox" role="switch" className="switch" checked={!!step.split} onChange={(e) => onChange({ split: e.target.checked })} />
            </label>
            {text("yes_reply", asksEmail ? "Reply after Yes, if you have their email" : "Reply after Yes", 1)}
          </div>
          {asksEmail && !step.split && <p className="text-[13px] text-muted @xl:col-span-2">Yes: you ask for their email. No: they skip that{linkLater ? " and still get the link" : ""}.</p>}
        </SideBySide>
      );
    case "message":
      return (
        <SideBySide>
          {message(action !== "none")}
          <Beside>{button("link_label")}</Beside>
        </SideBySide>
      );
    case "tag":
      return <div className="max-w-xs">{text("tag", "Tag", 1)}</div>;
    case "delay":
      return (
        <div className="max-w-xs">
          <label className="label">Seconds</label>
          <input type="number" min={1} className="input" value={step.seconds} onChange={(e) => onChange({ seconds: Number(e.target.value) })} />
        </div>
      );
  }
}
