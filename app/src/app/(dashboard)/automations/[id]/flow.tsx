"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { choices, nextStep, type Step, type StepType } from "@/lib/types";
import { spring } from "@/components/nav";
import { move, treeOf, type Node } from "./paths";
import { between, STEP_INFO } from "./steps";

const LINE = "border-ink/20";
const open = { height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } };
const shut = { height: 0, opacity: 0, overflow: "hidden" };
const fold = { height: { type: "spring", stiffness: 300, damping: 34 }, opacity: { duration: 0.18 } } as const;

type Props = {
  steps: Step[];
  trigger: string;
  /** Ids of the cards that are open. */
  opened: Set<string>;
  onToggle: (id: string) => void;
  /** What is in an open card. */
  body: (i: number) => ReactNode;
  /** The first thing that is wrong with a message, so a closed card shows it too. */
  problem: (i: number) => string | undefined;
  onSteps: (steps: Step[]) => void;
  onRemove: (i: number, el: HTMLElement | null) => void;
  /** Which kinds of message can be added on this path. */
  addable: (path?: string) => StepType[];
  onAdd: (t: StepType, path?: string) => void;
};

/** The whole conversation as cards that open and close. Where a message has two buttons that go on, two lines show the two ways. */
export function Flow(p: Props) {
  return <Line {...p} nodes={treeOf(p.steps)} />;
}

function Line({ nodes, path, ...p }: Props & { nodes: Node[]; path?: string }) {
  return nodes.map(({ step, paths }, k) => {
    const i = p.steps.indexOf(step);
    const next = nodes[k + 1];
    const goesOn = nextStep(p.steps, i) < p.steps.length;
    return (
      <div key={step.id ?? i} data-step className="space-y-3">
        <Card {...p} i={i} />
        {paths.length > 0 ? (
          <div className="@container">
            <div className={`grid gap-x-4 gap-y-5 pl-1 @lg:pl-0 ${paths.length > 2 ? "@lg:grid-cols-2 @3xl:grid-cols-3" : "@lg:grid-cols-2"}`}>
              {paths.map((x, n) => (
                <div key={x.path} className="relative min-w-0 space-y-3 pl-5 @lg:pl-0 @lg:pt-7">
                  {/* narrow: one line down the left side. Wide: lines that split up from the middle of the card. */}
                  <span aria-hidden className={`absolute bottom-3 left-0 top-3 rounded-l-2xl border-b-2 border-l-2 border-t-2 ${LINE} w-3 @lg:hidden`} />
                  <span aria-hidden className={`absolute top-0 hidden h-7 border-t-2 ${LINE} ${paths.length > 2 ? "left-0 right-0 border-t-2 !h-0 @lg:block" : n ? "-left-2 right-1/2 rounded-tr-2xl border-r-2 @lg:block" : "-right-2 left-1/2 rounded-tl-2xl border-l-2 @lg:block"}`} />
                  {paths.length > 2 && <span aria-hidden className={`absolute left-1/2 top-0 hidden h-7 border-l-2 ${LINE} @lg:block`} />}
                  <p className="relative mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-full bg-tint px-3.5 py-1.5 text-[13px] font-semibold shadow-[0_4px_14px_rgba(20,21,23,0.1)] @max-lg:mx-0">
                    <span className="truncate">{x.choice.label || `Button ${n + 1}`}</span>
                  </p>
                  <Line {...p} nodes={x.nodes} path={x.path} />
                  {!x.nodes.length && <p className="text-center text-[13px] text-muted @max-lg:text-left">{goesOn ? "No extra message." : "No message yet."}</p>}
                  <AddTo types={p.addable(x.path)} onAdd={(t) => p.onAdd(t, x.path)} />
                </div>
              ))}
            </div>
            <Between>{goesOn ? <>↓ Then, for everyone{path ? " on this path" : ""}</> : "End of the conversation"}</Between>
          </div>
        ) : (next || !path) ? (
          <Between>{next || goesOn ? <>↓ {between(p.steps, i, p.trigger)}</> : "End of the conversation"}</Between>
        ) : null}
      </div>
    );
  });
}

const Between = ({ children }: { children: ReactNode }) => <p className="py-1 text-center text-[13px] font-medium text-muted">{children}</p>;

/** One message. Closed it shows the start of the text and the buttons; a tap on it opens it. */
export function Card({ steps, i, opened, onToggle, body, problem, onSteps, onRemove, bare }: Pick<Props, "steps" | "opened" | "onToggle" | "body" | "problem" | "onSteps" | "onRemove"> & { i: number; /** In the drawing: the card around it is already there. */ bare?: boolean }) {
  const s = steps[i], id = s.id ?? String(i);
  const isOpen = opened.has(id);
  const wrong = problem(i);
  const text = "text" in s ? s.text : s.type === "tag" ? s.tag : `${s.seconds} second${s.seconds === 1 ? "" : "s"}`;
  const labels = s.type === "follow_gate" ? [s.profile_button_label, s.confirm_button_label] : s.type === "deliver" ? [s.button_label] : choices(s).map((c) => c.label);
  const up = move(steps, i, -1), down = move(steps, i, 1);
  const tools = (className: string) => (
    <div className={`shrink-0 gap-1 ${className}`}>
      <button type="button" aria-label="Move up" className="btn h-9 w-9 !p-0" disabled={!up} onClick={() => up && onSteps(up)}>↑</button>
      <button type="button" aria-label="Move down" className="btn h-9 w-9 !p-0" disabled={!down} onClick={() => down && onSteps(down)}>↓</button>
      <button type="button" aria-label="Remove message" className="btn-danger h-9 w-9 !p-0" onClick={(e) => onRemove(i, e.currentTarget.closest<HTMLElement>("[data-step]"))}>✕</button>
    </div>
  );
  return (
    <div className={`${bare ? "" : "card"} @container ${wrong && !isOpen ? "ring-2 ring-orange/60" : ""}`}>
      <div className="flex items-center gap-2 p-4 @md:px-5">
        <button type="button" aria-expanded={isOpen} title={STEP_INFO[s.type].help} onClick={() => onToggle(id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fill text-lg">{STEP_INFO[s.type].icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold leading-tight"><span className="mr-1 text-muted">{i + 1}.</span>{STEP_INFO[s.type].label}</span>
            {!isOpen && <span className="mt-0.5 block truncate text-[14px] text-muted">{text.replace(/\s+/g, " ").trim() || "No text yet"}</span>}
          </span>
        </button>
        {tools("hidden @md:flex")}
        <button type="button" aria-label={isOpen ? "Close this message" : "Open this message"} onClick={() => onToggle(id)} className="btn h-9 w-9 shrink-0 !p-0">
          <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>
      {!isOpen && (labels.length > 0 || wrong) && (
        <div className="-mt-1 space-y-2 px-4 pb-4 @md:pl-[68px] @md:pr-5">
          {labels.length > 0 && <div className="flex flex-wrap gap-1.5">{labels.map((l, n) => <span key={n} className="max-w-full truncate rounded-full bg-fill px-2.5 py-1 text-[12px] font-medium">{l || "Button without a name"}</span>)}</div>}
          {wrong && <p className="text-[13px] font-medium text-orange">{wrong}</p>}
        </div>
      )}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div key="body" initial={shut} animate={open} exit={shut} transition={fold}>
            <div className="px-4 pb-5 pt-1 @md:px-5">
              {body(i)}
              {tools("mt-4 flex justify-end @md:hidden")}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** "+ Add message" below a button; the kinds of message only show after a tap, so a path stays short. */
function AddTo({ types, onAdd }: { types: StepType[]; onAdd: (t: StepType) => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex flex-wrap justify-center gap-1.5 @max-lg:justify-start">
      <button type="button" aria-expanded={show} className="btn btn-sm bg-tint/60" onClick={() => setShow(!show)}>{show ? "Cancel" : "+ Add message"}</button>
      <AnimatePresence>
        {show && types.map((t) => (
          <motion.button key={t} type="button" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring} className="btn btn-sm bg-tint/60" onClick={() => { setShow(false); onAdd(t); }}>
            {STEP_INFO[t].icon} {STEP_INFO[t].label}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}
