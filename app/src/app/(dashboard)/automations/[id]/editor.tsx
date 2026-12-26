"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { buttonAction, choices, directSteps, EMAIL_TEXTS, firstDm, flowProblems, hasLink, mediaIds, missingPermission, needsReel, nextStep, NO_REEL, opensWithLink, pathOf, REEL_FIRST, splits, stepsAfter, triggersOf, type Automation, type Step, type StepType, type Trigger } from "@/lib/types";
import { MISSING, missingSetup } from "@/lib/details";
import type { IgMedia } from "@/lib/instagram";
import type { LibraryEntry } from "@/lib/library-items";
import { saveAutomation, toggleAutomation } from "../../actions";
import { LinkButton, spring } from "@/components/nav";
import { RemovePopup } from "@/components/remove-automation";
import { Popup } from "@/components/popup";
import { DrawnCheck } from "@/components/saved";
import { foldAway } from "@/lib/fold";
import { nudge } from "@/lib/nudge";
import { PencilIcon } from "@/components/pencil-icon";
import { Segmented } from "@/components/segmented";
import { PostPicker, type PickablePost } from "./post-picker";
import { LibraryLink } from "./library-link";
import { ChatPreview } from "./chat-preview";
import { VIEW_BUTTON } from "./view-button";
import { FILL_AREA, Variables, type Variable } from "./variables";
import { useEdits, useUnsavedGuard } from "./unsaved-guard";
import { addWords, KeywordBox } from "./keyword-box";
import { ReplyPills, withDraft } from "./reply-pills";
import { CLASH_SHORT, clashOf, type Starter } from "@/lib/clash";
import { sortTriggers } from "@/lib/triggers";
import { StoryPicker } from "./story-picker";
import { TriggerSelect } from "./trigger-select";
import { StepFields } from "./step-fields";
import { FLOW_COOKIE } from "@/lib/small-menu";
import { Flow } from "./flow";
import { FlowMap } from "./flow-map";
import { addBranch, append, below, duplicate, insert, liveSteps, looseRoots, looseSteps, lost, moveTo, removeButton, rootOf, sameLine, splitAnswers, tidy, together, without, type Place } from "./paths";
import { buttonTooLong, deliveryOf, EMAIL_STEPS, lateFollowCheck, newStep, STEP_INFO, withFollowCheck, type Delivery } from "./steps";

export default function Editor({ initial, loose: startLoose, live, username, media, mediaError, ready, library, results, visual: startVisual }: { initial: Automation; /** Messages in the drawing that aren't connected yet. */ loose: Step[]; /** The automations that are on: two can't answer the same keyword. */ live: Starter[]; /** On Instagram. */ username: string; media: IgMedia[]; mediaError: string | null; /** What is filled in under Settings. */ ready: { details: boolean; sender: boolean }; library: LibraryEntry[]; /** Null while it is new. */ results: ReactNode; /** How part 3 was shown last time on this device. */ visual: boolean }) {
  const [every] = useState(() => together(initial.steps, startLoose)); // every message gets its id
  const [begun] = useState<Automation>(() => ({ ...initial, steps: liveSteps(every) }));
  const [a, setA] = useState(begun);
  const [loose, setLoose] = useState(() => looseSteps(every));
  /** The conversation and the loose branches in one list: a.steps comes first, so the places in it are the same. */
  const all = [...a.steps, ...loose];
  // A saved automation opens as an overview; tap a card to change it.
  const [opened, setOpened] = useState<Set<string>>(() => new Set(initial.id ? [] : begun.steps.map((s) => s.id!)));
  /** A change that would also take away the messages below a button: that is asked first. */
  const [askLost, setAskLost] = useState<{ steps: Step[]; count: number } | null>(null);
  const [visual, setVisual] = useState(startVisual); // part 3 as a drawing instead of cards below each other
  const [editing, setEditing] = useState<string | null>(null); // the message that is open in the drawing
  const [words, setWords] = useState(initial.keywords);
  const [wordDraft, setWordDraft] = useState("");
  const keywords = addWords(words, wordDraft); // a typed but not yet added word counts too
  const [error, setError] = useState<string | null>(null);
  const { saved, changed, begin } = useEdits();
  const [tellConsent, setTellConsent] = useState(false); // pop-up about consent, when they start asking for emails
  const [items, setItems] = useState(library); // grows when something is added from here
  const nameField = useRef<HTMLTextAreaElement>(null);
  const [askDelete, setAskDelete] = useState(false);
  const liveSwitch = useRef<HTMLLabelElement>(null);
  const [tried, setTried] = useState(false); // tried to turn it on while something has to happen first
  const [showResults, setShowResults] = useState(false); // same page, so unsaved changes stay
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), 1800);
    return () => clearTimeout(t);
  }, [justSaved]);
  const guard = useUnsavedGuard(!saved);
  const [replyDraft, setReplyDraft] = useState("");
  const [delivery, setDelivery] = useState<Delivery>(deliveryOf(initial.steps));
  // What a switch between "direct" and "email" took out, so switching back restores it.
  const parked = useRef<{ /** The steps before and after the last switch: switching straight back restores them exactly. */ before?: Step[]; after?: string; email: Step[]; deliver?: Step; opening?: Step; openingWasLink: boolean }>({ email: [], openingWasLink: false });
  const [pending, start] = useTransition();
  // "Discard changes" goes back to what was saved last; "Undo" brings the edits back.
  type Edits = { a: Automation; loose: Step[]; words: string[]; wordDraft: string; replyDraft: string; delivery: Delivery };
  const [lastSaved, setLastSaved] = useState<Edits>({ a: begun, loose: looseSteps(every), words: initial.keywords, wordDraft: "", replyDraft: "", delivery: deliveryOf(initial.steps) });
  const [discarded, setDiscarded] = useState<Edits | null>(null);
  useEffect(() => {
    if (!discarded) return;
    const t = setTimeout(() => setDiscarded(null), 8000);
    return () => clearTimeout(t);
  }, [discarded]);
  const router = useRouter();

  const set = <K extends keyof Automation>(k: K, v: Automation[K]) => {
    setA((p) => ({ ...p, [k]: v }));
    changed();
  };
  const setAll = (steps: Step[]) => { set("steps", liveSteps(steps)); setLoose(looseSteps(steps)); };
  const putSteps = (steps: Step[]) => {
    const fresh = steps.filter((s) => !all.some((x) => x.id === s.id));
    if (fresh.length === 1) { // a new message opens at once
      setOpened((o) => new Set(o).add(fresh[0].id!));
      if (visual) setEditing(fresh[0].id!);
    }
    setAll(steps);
  };
  /** Puts every message in its place first; asks when some would get lost. */
  const setSteps = (list: Step[], steps = tidy(list)) => {
    const count = lost(list, steps);
    if (count) setAskLost({ steps, count });
    else putSteps(steps);
  };
  const setStep = (i: number, patch: Partial<Step>) => setSteps("split" in patch && patch.split ? splitAnswers(all, i) : all.map((s, j) => (j === i ? ({ ...s, ...patch } as Step) : s)));
  const remove = async (i: number, el: HTMLElement | null) => {
    const steps = without(all, i);
    const count = below(all, i);
    if (count) return setAskLost({ steps, count });
    const undo = await foldAway(el);
    // The next message can take over this element, so the fold ends in the same moment it is removed.
    flushSync(() => { setA((p) => ({ ...p, steps: liveSteps(steps) })); setLoose(looseSteps(steps)); });
    undo();
    changed();
  };

  const show = (e: Edits) => {
    setA(e.a);
    setLoose(e.loose);
    setWords(e.words);
    setWordDraft(e.wordDraft);
    setReplyDraft(e.replyDraft);
    setDelivery(e.delivery);
    setError(null);
  };
  function discard() {
    setDiscarded({ a, loose, words, wordDraft, replyDraft, delivery });
    show(lastSaved);
    begin()();
  }
  function undoDiscard() {
    if (!discarded) return;
    show(discarded);
    changed();
    setDiscarded(null);
  }

  function switchDelivery(to: Delivery) {
    if (to === delivery) return;
    const before = a.steps;
    if (parked.current.before && parked.current.after === JSON.stringify(before)) {
      const back = parked.current.before;
      parked.current = { ...parked.current, before, after: JSON.stringify(back) };
      if (to === "email") setTellConsent(true);
      setDelivery(to);
      return setAll(together(back, loose));
    }
    // Who said no goes on without the email question, so those messages stay.
    const question = before.find((s) => s.type === "newsletter_optin" && s.split);
    let steps = before.map((s) => (to === "direct" && question && s.in === pathOf(question, "no") ? ({ ...s, in: question.in } as Step) : s));
    const first = steps.find((s) => s.type === "opening_dm"); // a follow check can come before it
    const swapFirst = (to: Step) => { steps = steps.map((s) => (s === first ? to : s)); };
    const p = parked.current;
    if (to === "email") {
      setTellConsent(true);
      // Already asked for after the link: move it in front instead of asking twice.
      const asked = steps.filter((s) => EMAIL_STEPS.includes(s.type));
      if (asked.length) p.email = asked;
      steps = steps.filter((s) => !EMAIL_STEPS.includes(s.type));
      p.openingWasLink = first?.type === "opening_dm" && buttonAction(first) === "link";
      if (first?.type === "opening_dm") {
        // "Here it is, tap to open" is wrong when something still comes first. Only the untouched example text is replaced.
        const [example] = directSteps();
        const untouched = example.type === "opening_dm" && first.text === example.text && first.button_label === example.button_label;
        p.opening = untouched ? first : undefined;
        swapFirst({ ...first, ...(untouched ? EMAIL_TEXTS.opening : {}), button_action: "next" });
      }
      if (!steps.some((s) => s.type === "deliver")) steps.push(p.deliver ?? newStep("deliver"));
      steps = steps.map((s) => (s.type === "deliver" ? { ...s, send_email: ready.sender } : s));
      // First permission, then the address. Whatever was there before the switch comes back in its own order.
      const email = p.email.some((s) => s.type === "ask_email") ? p.email : [newStep("newsletter_optin"), newStep("ask_email")];
      const upToAsk = email.findIndex((s) => s.type === "ask_email") + 1;
      const link = steps.findIndex((s) => s.type === "deliver");
      const same = (s: Step) => ({ ...s, in: steps[link].in }) as Step; // on the same path as the link
      const [ask, later] = [email.slice(0, upToAsk).map(same), email.slice(upToAsk).map(same)];
      steps = [...steps.slice(0, link), ...ask, ...steps.slice(link), ...later];
    } else {
      p.email = steps.filter((s) => EMAIL_STEPS.includes(s.type));
      steps = steps.filter((s) => !EMAIL_STEPS.includes(s.type)).map((s) => (s.type === "deliver" ? { ...s, send_email: false } : s));
      if (p.openingWasLink && first) {
        p.deliver = steps.find((s) => s.type === "deliver");
        steps = steps.filter((s) => s.type !== "deliver");
      }
      const example = first?.type === "opening_dm" && first.text === EMAIL_TEXTS.opening.text && first.button_label === EMAIL_TEXTS.opening.button_label;
      if (p.opening && example) swapFirst(p.opening);
      else if (p.openingWasLink && first?.type === "opening_dm") swapFirst({ ...first, button_action: "link" });
    }
    steps = tidy(steps);
    p.before = before;
    p.after = JSON.stringify(steps);
    setDelivery(to);
    setAll(together(steps, loose));
  }

  const draft = needsReel(a);
  const clash = clashOf({ ...a, keywords }, live);
  const missing = missingSetup(a.steps, ready);
  const problems = flowProblems({ ...a, keywords });
  const wrong = problems[0] && (problems[0].step === null ? problems[0].message : `Finish message ${problems[0].step + 1} first`);
  const first = draft ? REEL_FIRST : missing ? MISSING[missing].short : wrong || (clash && !a.active ? CLASH_SHORT : null); // what has to happen before it can be turned on
  function save(activate?: boolean, then?: () => void) {
    if (draft ? (activate ?? a.active) : (missing || wrong || clash) && activate) {
      guard.stay();
      setTried(true);
      nudge(liveSwitch.current);
      return;
    }
    setTried(false);
    setError(null);
    setDiscarded(null);
    const markSaved = begin();
    const public_replies = withDraft(a.public_replies.map((t) => t.trim()).filter(Boolean), replyDraft); // a typed but not yet added reply counts too
    setReplyDraft("");
    setA((p) => ({ ...p, public_replies }));
    const body = { ...a, loose, public_replies, active: activate ?? a.active, keywords };
    const { id, created_at, updated_at, ...rest } = body;
    void created_at; void updated_at;
    start(async () => {
      const r = await saveAutomation(id || null, JSON.stringify(rest));
      if (!r.ok) {
        guard.stay();
        const why = r.error || "Could not save.";
        // Turning off must always work, also when the new texts can't be saved yet.
        if (activate !== false || !id || (await toggleAutomation(id, false))) return setError(why);
        setA((p) => ({ ...p, active: false }));
        setLastSaved((l) => ({ ...l, a: { ...l.a, active: false } }));
        return setError(`It's off now, but your changes aren't saved yet. ${why}`);
      }
      markSaved();
      setLastSaved({ a: { ...a, public_replies, active: body.active, keywords: body.keywords }, loose, words: keywords, wordDraft: "", replyDraft: "", delivery });
      setJustSaved(true);
      if (activate !== undefined) setA((p) => ({ ...p, active: activate }));
      if (then) then();
      else if (!id && r.id) guard.moveTo(`/automations/${r.id}`);
      else router.refresh();
    });
  }

  const posts: PickablePost[] = media.map((m) => ({
    id: m.id, caption: m.caption, permalink: m.permalink, timestamp: m.timestamp, image: m.thumbnail_url || m.media_url,
    kind: m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : "Post",
  }));
  // Saved posts that are older than the loaded ones still get their tile (details are only kept for the first).
  mediaIds(initial).forEach((id, i) => {
    if (posts.some((p) => p.id === id)) return;
    posts.push(i ? { id, permalink: "" } : { id, caption: initial.media_caption || undefined, permalink: initial.media_permalink || "", image: initial.media_thumbnail || undefined });
  });
  const pickMedia = (ids: string[], any = false) => {
    const m = posts.find((x) => x.id === ids[0]);
    changed();
    setA((p) => ({ ...p, media_id: ids.join(",") || (any ? null : NO_REEL), media_permalink: m?.permalink || null, media_caption: m?.caption ?? null, media_thumbnail: m?.image ?? null }));
  };
  const usesName = JSON.stringify([a.steps, a.public_replies]).includes("{resource_title}");
  const firstLink = a.steps.findIndex((s) => buttonAction(s) === "link");
  // {email} is only known once they have sent it, so only after that question.
  const variables = (i: number): Variable[] => [
    { code: "first_name", label: "First name" },
    { code: "last_name", label: "Last name" },
    { code: "name", label: "Full name" },
    { code: "username", label: "Username" },
    ...(sameLine(all, all[i]?.in).some((s) => s.type === "ask_email" && all.indexOf(s) < i) ? [{ code: "email", label: "Email address" }] : []),
    ...(delivery === "email" || usesName ? [{ code: "resource_title", label: "Name of the file or link" }] : []),
  ];
  // "Also email it" belongs to the message that sends the link; it is shown in part 2, where the email itself is written.
  const mails = a.steps.some((s) => s.type === "deliver" && s.send_email);
  const setMails = (on: boolean) => set("steps", a.steps.map((s) => (s.type === "deliver" ? { ...s, send_email: on } : s)));
  const linkFirst = opensWithLink(a);
  const askFirst = missingPermission(a.steps);
  const addable = (Object.keys(STEP_INFO) as StepType[]).filter((t) => (t !== "newsletter_optin" || askFirst >= 0 || delivery === "email") && (t !== "ask_email" || !a.steps.some((s) => s.type === "ask_email")) && (t !== "follow_gate" || !a.steps.some((s) => s.type === "follow_gate")) && (t !== "opening_dm" || !a.steps.some((s) => s.type === "opening_dm")));
  const addPermission = () => setSteps([...all.slice(0, askFirst), { ...newStep("newsletter_optin"), in: a.steps[askFirst].in } as Step, ...all.slice(askFirst)]);
  /** On the path of a button: no second email question, follow check or permission for the same person, and never a second first message. */
  const addableOn = (path?: string): StepType[] => {
    const has = new Set(sameLine(a.steps, path).map((s) => s.type));
    return (Object.keys(STEP_INFO) as StepType[]).filter((t) => t !== "opening_dm" && !(["ask_email", "follow_gate", "newsletter_optin"].includes(t) && has.has(t)) && (t !== "newsletter_optin" || has.has("ask_email") || delivery === "email"));
  };
  const addOn = (t: StepType, path?: string) => {
    if (t === "ask_email" && delivery === "direct") setTellConsent(true);
    putSteps(append(all, t === "deliver" && delivery === "direct" ? ({ ...newStep(t), send_email: false } as Step) : newStep(t), path));
  };
  /** For the plus on a line of the drawing. */
  const addableAt = ({ path, before }: Place): StepType[] => {
    const probe = insert(all, { type: "tag", tag: "x", id: "probe" }, path, before);
    const i = probe.findIndex((s) => s.id === "probe");
    // Anyone who comes past here can only get these once.
    const once = new Set([...sameLine(all, path), ...stepsAfter(probe, i)].map((s) => s.type));
    const types = (Object.keys(STEP_INFO) as StepType[]).filter((t) => t !== "opening_dm" && !(["ask_email", "follow_gate", "newsletter_optin"].includes(t) && once.has(t)) && (t !== "newsletter_optin" || once.has("ask_email") || delivery === "email"));
    const opening = !rootOf(all, path) && !a.steps.some((s) => s.type === "opening_dm") && (i === 0 || firstDm({ trigger_type: a.trigger_type, steps: probe }, i));
    return opening ? ["opening_dm", ...types] : types;
  };
  const addAt = (t: StepType, { path, before }: Place) => {
    const steps = insert(all, t === "deliver" && delivery === "direct" ? ({ ...newStep(t), send_email: false } as Step) : newStep(t), path, before);
    if (t === "ask_email" && delivery === "direct") {
      setTellConsent(true);
      setDelivery(deliveryOf(liveSteps(steps))); // before the link, it is the email flow of part 2
    }
    putSteps(steps);
  };
  /** Changes to several messages at once in the drawing. The last one can be undone, as long as nothing else changed. */
  const [undo, setUndo] = useState<{ before: Step[]; after: string } | null>(null);
  const rearrange = (steps: Step[]) => {
    setUndo({ before: all, after: JSON.stringify(steps) });
    const now = liveSteps(steps);
    if (deliveryOf(now) === "email") setDelivery("email"); // part 2 then asks for what the email flow needs
    setAll(steps);
  };
  const lateCheck = lateFollowCheck(a.steps);
  const placeFollowCheck = () => putSteps(tidy([...withFollowCheck(a.steps), ...loose]));
  const addStep = (t: StepType) => {
    if (t === "follow_gate") return placeFollowCheck();
    // Straight in the DM: before the link it is the email flow of part 2, after the link it just comes next (permission first).
    if (t === "ask_email" && delivery === "direct") {
      if (firstLink < 0) return switchDelivery("email");
      setTellConsent(true);
      return setSteps([...a.steps, ...(a.steps.some((s) => s.type === "newsletter_optin") ? [] : [newStep("newsletter_optin")]), newStep(t), ...loose]);
    }
    if (t === "newsletter_optin" && askFirst >= 0) return addPermission();
    const own = t === "deliver" && delivery === "direct" ? ({ ...newStep(t), send_email: false } as Step) : newStep(t);
    if (t !== "opening_dm") return setSteps([...a.steps, own, ...loose]);
    return setSteps(a.steps[0]?.type === "follow_gate" ? [a.steps[0], own, ...a.steps.slice(1), ...loose] : [own, ...all]);
  };

  const fields = (i: number) => (
    <div {...FILL_AREA}>
      <StepFields variables={variables(i)} step={all[i]} a={a} next={all[nextStep(all, i)]} nextNumber={nextStep(all, i) + 1} showEmail={delivery === "email"} ownsLink={i === firstLink} asksEmail={stepsAfter(all, i).some((x) => x.type === "ask_email")} linkLater={stepsAfter(all, i).some(hasLink)} items={items} onItem={(x) => setItems((l) => [x, ...l.filter((y) => y.id !== x.id)])} onLink={(v) => set("resource_url", v)} onChange={(p) => setStep(i, p)} onRemoveButton={(key) => setSteps(all, removeButton(all, i, key))} />
    </div>
  );
  const trouble = (i: number) => problems.filter((p) => p.step === i).map((p) => (
    <p key={p.message} className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-orange/15 px-4 py-3 text-sm">
      {p.message}
      {buttonTooLong(all[i]) && p.message.includes("too long") && (
        <button type="button" className="btn btn-sm bg-tint/70" onClick={() => setStep(i, { button_action: "none" } as Partial<Step>)}>Send without a button</button>
      )}
    </p>
  ));

  const body = (i: number) => {
    const s = all[i];
    return (
      <>
        {s.type === "opening_dm" && (a.trigger_type !== "comment" || !!a.also?.length) && choices(s).length === 1 && buttonAction(s) === "next" && (
          <p className="mb-3 rounded-2xl bg-orange/15 px-4 py-3 text-sm">{a.trigger_type === "comment" ? "Only for comments. Who sends you a message already wrote to you, so for them" : "With this trigger the person already messaged you, so"} this first message is skipped and the next one is sent right away.</p>
        )}
        {s.type === "follow_gate" && (
          // Instagram only tells if someone follows once they have messaged the owner.
          <p className="-mt-1 mb-4 text-[14px] text-muted">Only sent to people who don&apos;t follow you yet{i === 0 && a.trigger_type === "comment" ? ", or who never messaged you: Instagram can't tell us then." : "."}</p>
        )}
        {fields(i)}
        {i === askFirst && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-orange/15 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 basis-60">You may only send newsletters to people who said yes. Ask for permission first.</span>
            <button type="button" className="btn btn-sm bg-tint/70" onClick={addPermission}>Add the question</button>
          </div>
        )}
        {i === lateCheck && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-orange/15 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 basis-60">The link is sent before this check, so everyone gets it.</span>
            <button type="button" className="btn btn-sm bg-tint/70" onClick={placeFollowCheck}>Check first</button>
          </div>
        )}
        {trouble(i)}
      </>
    );
  };
  const problem = (i: number) => problems.find((p) => p.step === i)?.message ?? (i === askFirst ? "Ask for permission to email first." : undefined);
  const showAs = (v: "list" | "visual") => {
    setVisual(v === "visual");
    setEditing(null);
    document.cookie = `${FLOW_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
  };
  const starts = triggersOf(a), onlyLink = starts.length === 1 && starts[0] === "ref_link";
  /** Ticks or unticks one way to start. The last one stays. */
  const pickTrigger = (t: Trigger) => {
    const now = sortTriggers(starts.includes(t) ? starts.filter((x) => x !== t) : [...starts, t]);
    if (!now) return;
    setA((p) => ({ ...p, trigger_type: now.trigger_type, also: now.also }));
    changed();
  };
  const word = a.match_mode === "any" ? "" : (keywords[0] ?? "");
  const startText = (a.also?.length ? triggersOf(a).map((t) => ({ comment: "Comment", dm_keyword: "DM", story_reply: "Story reply", ref_link: "Link" })[t]).join(" · ")
    : { comment: "Someone comments", dm_keyword: "Someone sends a DM", story_reply: "Someone replies to a story", ref_link: "Someone opens your link" }[a.trigger_type]) + (word ? ` “${word}”` : "");
  const allOpen = a.steps.length > 0 && a.steps.every((s) => opened.has(s.id!));

  const blocked = tried && !!first; // gone as soon as it is solved
  // Offered once nothing is missing any more. It never goes live by itself.
  const canTurnOn = !a.active && !first && !problems.length && (a.match_mode === "any" || !!keywords.length);
  const saveLabel = (draft || wrong) && !a.active ? "Save draft" : "Save";

  return (
    <div className="mx-auto max-w-[1400px] space-y-10 pb-44">
      <div className="space-y-5">
      <LinkButton href="/automations" className="card inline-flex h-10 items-center gap-1 !rounded-full pl-2.5 pr-4 text-[15px] font-medium transition active:scale-95">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
        Automations
      </LinkButton>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-3">
        {/* the invisible copy makes the field grow with the name, so long names wrap */}
        <div className="flex min-w-0 items-start gap-2 md:mr-3">
        <div className="page-title -mx-1 grid min-w-0 max-w-full [&>*]:col-start-1 [&>*]:row-start-1 [&>*]:rounded-2xl [&>*]:border-2 [&>*]:border-transparent [&>*]:px-1 [&>*]:[overflow-wrap:anywhere]">
          <span aria-hidden className="invisible whitespace-pre-wrap">{a.name || " "}</span>
          <textarea ref={nameField} aria-label="Automation name" rows={1} className="h-full w-0 min-w-full resize-none overflow-hidden bg-transparent outline-none focus:!border-ink/15" value={a.name} onChange={(e) => set("name", e.target.value.replace(/\n/g, " "))} />
        </div>
        <button type="button" aria-label="Rename this automation" title="Rename" className="btn mt-1 h-9 w-9 shrink-0 bg-tint/70 !p-0" onClick={() => nameField.current?.select()}><PencilIcon /></button>
        </div>
        {/* Always at the right, with the live switch last. The word stays "Live": only the dot and the switch show if it is on. */}
        <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 lg:ml-auto lg:flex-nowrap ${blocked ? "max-lg:pb-7" : ""}`}>
        {results && (
          <button type="button" className={VIEW_BUTTON} onClick={() => { if (!showResults) router.refresh(); setShowResults(!showResults); }}>
            {showResults ? "Edit automation" : "See results"}
          </button>
        )}
        {(!saved || !a.id) && <button type="button" className={`btn-save h-[46px] shrink-0 whitespace-nowrap !px-5 !text-[17px] ${saved ? "" : "save-glow"}`} disabled={pending} onClick={() => save()}>{saveLabel}</button>}
        {canTurnOn && <button type="button" className="btn-primary h-[46px] shrink-0 whitespace-nowrap !px-5 !text-[17px] max-md:hidden" disabled={pending} onClick={() => save(true)}>{saved && a.id ? "Turn on" : "Save & turn on"}</button>}
        <div className="relative shrink-0">
        <label ref={liveSwitch} className={`flex h-[46px] cursor-pointer items-center gap-3 rounded-full pl-5 pr-2.5 shadow-[0_6px_22px_rgba(20,21,23,0.08)] transition active:scale-[0.98] ${blocked ? "bg-red/20 text-red ring-2 ring-red" : a.active ? "bg-green/40" : "bg-tint/80"}`}>
          <i aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full transition-colors ${a.active ? "live-dot bg-green" : blocked ? "bg-red" : "bg-muted/50"}`} />
          <span className="text-[17px] font-semibold">Live</span>
          <input type="checkbox" role="switch" aria-label="Live" className="switch" checked={a.active} disabled={pending} aria-describedby={blocked ? "do-first" : undefined} onChange={() => save(!a.active)} />
        </label>
        {blocked && <p id="do-first" role="alert" className="absolute right-3 top-full mt-1.5 whitespace-nowrap text-[14px] font-medium text-red">{first}</p>}
        </div>
        </div>
      </div>
      </div>

      {showResults && <motion.div initial={{ opacity: 0, y: 28, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={spring}>{results}</motion.div>}

      {/* hidden, not removed: what you typed is still there when you come back */}
      <div className={showResults ? "hidden" : "space-y-10"}>
      {/* ---------------- trigger */}
      <section className="card relative z-10 space-y-6 p-5 md:p-7">
        <h2 className="card-title">1. Trigger</h2>
        <div className="grid gap-x-8 gap-y-5 md:grid-cols-[270px_minmax(0,1fr)]">
          <TriggerSelect value={starts} onPick={pickTrigger} />
          <div className="space-y-4">
            <div>
              <label className="label" htmlFor="keywords">{onlyLink ? "Codes in the link (capitals don’t matter)" : "Keywords (capitals don’t matter)"}</label>
              <KeywordBox id="keywords" words={words} draft={wordDraft} disabled={a.match_mode === "any" && !starts.includes("ref_link")} onDraft={(v) => { setWordDraft(v); changed(); }} onChange={(w) => { setWords(w); changed(); }} />
              {a.match_mode === "any" && !starts.includes("ref_link") && <p className="mt-1 text-[13px] text-muted">Off, because “Match” is set to any text: {starts.includes("dm_keyword") ? "every DM you get starts this" : "every message counts"}, so no keyword is needed.</p>}
            </div>
            {!onlyLink && (
              <div className="max-w-xs">
                <label className="label" htmlFor="match">Match</label>
                <select id="match" className="input" value={a.match_mode} onChange={(e) => set("match_mode", e.target.value as Automation["match_mode"])}>
                  <option value="contains">contains the keyword</option>
                  <option value="exact">is exactly the keyword</option>
                  <option value="any">any text</option>
                </select>
              </div>
            )}
          </div>
        </div>
        {starts.includes("ref_link") && (
          <div className="text-[14px] text-muted">
            <p>Your DM link. Put it in your bio, a story or an ad: who taps it lands in a chat with you, and this automation starts. New people first send you a message.</p>
            <code className="mt-2 inline-block select-all rounded-xl bg-fill px-3 py-2 text-ink [overflow-wrap:anywhere]">https://ig.me/m/{username}?ref={encodeURIComponent(keywords[0] ?? "KEYWORD")}</code>
          </div>
        )}

        {clash && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red/10 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 basis-60">{clash.text} {a.active ? "Use another keyword, or turn one of the two off." : "You can save this one, but not turn it on. Use another keyword, or turn the other one off."}</span>
            <LinkButton href={`/automations/${clash.id}`} className="btn btn-sm bg-tint/70">Open it</LinkButton>
          </div>
        )}
        {a.trigger_type === "comment" && (
          <div>
            {mediaError && <p className="mb-2 rounded-2xl bg-orange/15 px-4 py-3 text-sm text-ink">Couldn&apos;t load your posts ({mediaError}). Connect Instagram in Settings.</p>}
            <PostPicker posts={posts} value={mediaIds(a)} any={!a.media_id} onPick={(ids) => pickMedia(ids)} onAny={() => pickMedia([], true)} />
          </div>
        )}

        {starts.includes("story_reply") && <StoryPicker value={a.stories ?? []} onPick={(ids) => set("stories", ids)} />}

        {a.trigger_type === "comment" && (
          <div className="space-y-3">
            <label className="inset flex h-11 w-full max-w-md cursor-pointer items-center justify-between gap-4 px-4 text-[15px] font-medium">
              Auto-reply to the comment
              <input type="checkbox" role="switch" className="switch" checked={a.public_reply_enabled} onChange={(e) => set("public_reply_enabled", e.target.checked)} />
            </label>
            {a.public_reply_enabled && (
              <ReplyPills replies={a.public_replies} draft={replyDraft} onDraft={(v) => { setReplyDraft(v); changed(); }} onChange={(v) => set("public_replies", v)} />
            )}
          </div>
        )}
      </section>

      {/* ---------------- resource */}
      <section className="card space-y-5 p-5 md:p-7">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <h2 className="card-title">2. How they get it</h2>
          <Segmented label="How do they get it?" value={delivery} onChange={switchDelivery} options={[{ id: "direct", label: "Straight in the DM" }, { id: "email", label: "Ask for their email first" }]} />
        </div>
        {/* Direct: the link lives in the button (part 3). Email: the DM and the email share it, so it is asked here. */}
        {delivery === "email" && a.steps.some((s) => s.type === "deliver") && (
          <label className="inset flex min-h-11 w-full max-w-md cursor-pointer items-center justify-between gap-4 px-4 py-2.5 text-[15px] font-medium">
            <span>
              Also send it by email
              <span className="block text-[13px] font-normal text-muted">{mails ? "They get the link in the DM and in their inbox." : "They only get the link in the DM. You still collect their email."}</span>
            </span>
            <input type="checkbox" role="switch" className="switch" checked={mails} onChange={(e) => setMails(e.target.checked)} />
          </label>
        )}
        {missing && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red/10 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 basis-60"><b className="block font-semibold text-red">{MISSING[missing].short}</b>{MISSING[missing].why}</span>
            <LinkButton href={MISSING[missing].href} className="btn-danger">{MISSING[missing].button}</LinkButton>
          </div>
        )}
        {(delivery === "email" || usesName) && <div className="grid gap-4 md:grid-cols-2">
          {delivery === "email" && (
            <div>
              <label className="label" htmlFor="res-url">File or link they get{mails ? ", in the DM and in the email" : " in the DM"}</label>
              <LibraryLink id="res-url" className="input" value={a.resource_url || ""} placeholder="https://…" items={items} onItem={(i) => setItems((l) => [i, ...l.filter((x) => x.id !== i.id)])} onChange={(v) => set("resource_url", v)} />
            </div>
          )}
          <div>
            <label className="label" htmlFor="res-name">Name (fills in {"{resource_title}"} in your texts)</label>
            <input id="res-name" className="input" value={a.resource_title || ""} placeholder="AI agent guide" onChange={(e) => set("resource_title", e.target.value)} />
          </div>
          {delivery === "email" && mails && (
            <>
              <div {...FILL_AREA} className="max-w-xl space-y-4 md:col-span-2">
                <div>
                <label className="label" htmlFor="mail-subject">Email subject</label>
                <input data-fill id="mail-subject" className="input" value={a.email_subject || ""} onChange={(e) => set("email_subject", e.target.value)} />
                </div>
                <div className="space-y-2">
                <label className="label" htmlFor="mail-body">Email text (empty line = new paragraph, [text](url) = link)</label>
                <textarea data-fill id="mail-body" className="input textarea-tall" value={a.email_body || ""} onChange={(e) => set("email_body", e.target.value)} />
                <Variables options={variables(a.steps.length)} />
                </div>
              </div>
            </>
          )}
        </div>}
      </section>

      {/* ---------------- steps */}
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_330px]">
      <section className="min-w-0 space-y-3">
        <div className="mb-5 flex min-h-11 flex-wrap items-center gap-x-5 gap-y-3 px-1">
          <h2 className="card-title">3. Conversation flow</h2>
          <Segmented small label="Show the conversation as" value={visual ? "visual" : "list"} onChange={showAs} options={[{ id: "list", label: "List" }, { id: "visual", label: "Visual" }]} />
          {!visual && a.steps.length > 1 && <button type="button" className="btn btn-sm ml-auto" onClick={() => setOpened(new Set(allOpen ? [] : a.steps.map((s) => s.id!)))}>{allOpen ? "Close all" : "Open all"}</button>}
        </div>
        {visual ? <FlowMap steps={all} trigger={a.trigger_type} start={startText} problem={problem} addable={addableAt} onAdd={addAt}
          onBranch={(kind, at) => putSteps(addBranch(all, at, kind, newStep))} onMove={(ids, to) => rearrange(moveTo(all, ids, to))}
          onCopy={(ids) => { const { steps, copied } = duplicate(all, ids); rearrange(steps); return copied; }} onDelete={(ids) => rearrange(tidy(all.filter((s) => !ids.has(s.id!))))}
          onUndo={undo && undo.after === JSON.stringify(all) ? () => { setAll(undo.before); setUndo(null); } : undefined}
          opened={editing} onOpen={setEditing} body={body} onSteps={setAll} onRemove={(i) => { setEditing(null); void remove(i, null); }} /> : <Flow
          steps={a.steps} trigger={a.trigger_type} opened={opened} body={body} problem={problem}
          onToggle={(id) => setOpened((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; })}
          onSteps={(steps) => setAll([...steps, ...loose])} onRemove={remove} addable={addableOn} onAdd={addOn}
        />}
        {linkFirst && a.steps.length === 1 && <p className="text-center text-[13px] text-muted">What you add here is sent once they reply, within 24 hours.</p>}
        {!visual && loose.length > 0 && <p className="text-[13px] text-muted">{looseRoots(loose).length === 1 ? "One branch isn’t" : `${looseRoots(loose).length} branches aren’t`} connected yet. You see {looseRoots(loose).length === 1 ? "it" : "them"} under Visual.</p>}
        {!visual && <>
        {a.steps.some((s) => !s.in && splits(s)) && <p className="pt-2 text-[13px] font-medium text-muted">Add a message for everyone, after these paths:</p>}
        <div className="flex flex-wrap gap-2">
          {addable.map((t) => (
            <button key={t} type="button" className="btn btn-sm bg-tint/60" onClick={() => addStep(t)}>
              + {STEP_INFO[t].icon} {STEP_INFO[t].label}
            </button>
          ))}
        </div>
        </>}
      </section>

      <ChatPreview a={a} keyword={word} names={Object.fromEntries(items.map((i) => [i.href, i.title]))} />
      </div>

      {a.id && (
        <div className="flex justify-center pt-2">
          <button type="button" className="btn-danger" disabled={pending} onClick={() => setAskDelete(true)}>Delete this automation</button>
        </div>
      )}

      </div>

      {/* ---------------- save bar: only there when there is something to save */}
      <AnimatePresence initial={false}>
        {(!saved || !a.id || error || justSaved || discarded) && (
          <motion.div key="save-bar" className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-30 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-[24px] bg-tint/90 p-2 pl-4 shadow-[0_12px_40px_rgba(0,0,0,0.14)] ring-1 ring-ink/5 backdrop-blur-xl side:bottom-[calc(env(safe-area-inset-bottom)+12px)] md:bottom-[92px] md:left-[calc(var(--side)+12px)] side:md:bottom-5" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={spring}>
            {error || blocked ? <span role={error ? "alert" : undefined} className="basis-full text-sm font-medium text-red md:flex-1 md:basis-auto">{error || first}</span> : (
              <span role="status" className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-sm text-muted">
                {pending ? <><span className="spinner" /> Saving…</> : saved && discarded ? <span className="font-medium text-ink">Changes discarded</span> : saved && a.id ? <span className="flex items-center gap-1.5"><DrawnCheck /> All saved</span> : <><i className="h-2 w-2 shrink-0 rounded-full bg-orange" /><span className="whitespace-nowrap font-medium text-ink">Not saved yet</span></>}
              </span>
            )}
            {!saved && <button type="button" className="btn" disabled={pending} onClick={discard}>Discard changes</button>}
            {saved && discarded && <button type="button" className="btn" disabled={pending} onClick={undoDiscard}>Undo</button>}
            {(!saved || !a.id) && (
              // On a phone the save buttons get a line of their own.
              <span className={`flex gap-2 ${a.active ? "" : "basis-full pr-2 [&>button]:flex-1 md:basis-auto md:pr-0 md:[&>button]:flex-none"}`}>
                <button type="button" className={`btn-save ${saved ? "" : "save-glow"}`} disabled={pending} onClick={() => save()}>{saveLabel}</button>
                {canTurnOn && <button type="button" className="btn-primary" disabled={pending} onClick={() => save(true)}>Save & turn on</button>}
              </span>
            )}
            {error && a.active && !saved && <button type="button" className="btn-primary" disabled={pending} onClick={() => save(false)}>Turn off & save</button>}
            {error && saved && a.id && <button type="button" className="btn" onClick={() => setError(null)}>OK</button>}
          </motion.div>
        )}
      </AnimatePresence>
      <Popup open={!!guard.exit} onCancel={guard.stay} title="Save your changes?" text="You changed this automation but haven't saved it yet. If you leave now, your changes are lost.">
        <button type="button" autoFocus className="btn-save" disabled={pending} onClick={() => save(undefined, () => guard.exit && guard.leave(guard.exit))}>
          {pending ? <><span className="spinner" /> Saving…</> : "Save and leave"}
        </button>
        <button type="button" className="btn-danger" disabled={pending} onClick={() => guard.exit && guard.leave(guard.exit)}>Leave without saving</button>
        <button type="button" className="btn" disabled={pending} onClick={guard.stay}>Keep editing</button>
      </Popup>
      <Popup open={!!askLost} onCancel={() => setAskLost(null)} title={askLost?.count === 1 ? "Remove 1 message too?" : `Remove ${askLost?.count ?? 0} messages too?`} text={`${askLost?.count === 1 ? "The message" : "The messages"} on the path below will be removed as well.`}>
        <button type="button" className="btn-danger" onClick={() => { if (askLost) setAll(askLost.steps); setAskLost(null); }}>Remove</button>
        <button type="button" autoFocus className="btn" onClick={() => setAskLost(null)}>Keep</button>
      </Popup>
      <Popup open={tellConsent} onCancel={() => setTellConsent(false)} title="Ask for consent first" text={`An email address is personal data. Under European privacy law (GDPR), you may only send newsletters to people who clearly said yes. ${askFirst < 0 ? "Your automation asks that, before it asks for their email." : "Your automation doesn’t ask that yet: add the question."}`}>
        <p className="mb-2 text-[14px] text-muted">In the question, say what you will send and how often, and that they can unsubscribe at any time. Also add a link to your <a href="/privacy" target="_blank" className="link">privacy page</a>.</p>
        <button type="button" autoFocus className="btn-primary" onClick={() => setTellConsent(false)}>Got it</button>
      </Popup>
      {a.id && <RemovePopup id={a.id} name={initial.name} live={a.active} open={askDelete} onClose={() => setAskDelete(false)} onGone={() => { router.replace("/automations"); router.refresh(); }} />}
    </div>
  );
}
