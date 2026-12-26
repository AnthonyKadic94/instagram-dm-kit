import { BUTTONS_MAX, buttonAction, choices, nextStep, parentOf, pathChoices, pathOf, splits, textLimit, textSize, type Choice, type MoreButton, type Step } from "@/lib/types";

/**
 * Editing a conversation that splits. The steps are one flat list (see "paths" in lib/types.ts); here they are a tree for a
 * moment, so a message always takes along what is below its buttons. Every change ends with tidy().
 */
export type Node = { step: Step; /** One per button that goes on in its own way. */ paths: { path: string; choice: Choice; nodes: Node[] }[] };

const at = (s: Step, path: string | undefined): Step => {
  if (s.in === path) return s;
  const { in: _old, ...rest } = s;
  void _old;
  return (path ? { ...rest, in: path } : rest) as Step;
};

function withIds(steps: Step[]): Step[] {
  let max = Math.max(0, ...steps.map((s) => Number(/^s(\d+)$/.exec(s.id ?? "")?.[1] ?? 0)));
  const used = new Set<string>();
  return steps.map((s) => {
    const id = s.id && !used.has(s.id) ? s.id : `s${++max}`;
    used.add(id);
    return id === s.id ? s : { ...s, id };
  });
}

export const treeOf = (steps: Step[], path?: string): Node[] =>
  steps.filter((s) => s.in === path).map((step) => ({ step, paths: pathChoices(step).map((choice) => ({ path: pathOf(step, choice.key), choice, nodes: treeOf(steps, pathOf(step, choice.key)) })) }));
/**
 * Loose branches: cards in the drawing that nothing leads to yet. Their messages are on a path of their own ("loose1.a"), always after
 * the real conversation, and they are saved apart from it (lib/loose.ts). So the app that sends the messages never sees them.
 */
export const isLoose = (path?: string) => /^loose\d+\./.test(path ?? "");
/** The path on top: undefined for the conversation itself, "loose1.a" for what is in that loose branch, however deep. */
export function rootOf(steps: Step[], path?: string): string | undefined {
  for (let n = 0; path && !isLoose(path) && n < 50; n++) path = steps[parentOf(steps, path)]?.in;
  return path;
}
export const looseRoots = (steps: Step[]) => [...new Set(steps.map((s) => s.in).filter((p): p is string => isLoose(p)))];
export const liveSteps = (steps: Step[]) => steps.filter((s) => !rootOf(steps, s.in));
export const looseSteps = (steps: Step[]) => steps.filter((s) => rootOf(steps, s.in));
/** All trees below each other as one list: first the conversation, then the loose branches. */
const forest = (steps: Step[]) => [undefined, ...looseRoots(steps)].map((path) => ({ path, nodes: treeOf(steps, path) }));
const flat = (nodes: Node[], path?: string): Step[] => nodes.flatMap((n) => [at(n.step, path), ...n.paths.flatMap((p) => flat(p.nodes, p.path))]);

/**
 * Puts every step in its place. When a message no longer splits, what was below its first button simply comes next. What was below a
 * button that is gone, is gone too: the editor asks first when that happens (lost).
 */
export function tidy(all: Step[]): Step[] {
  const steps = withIds(all);
  const placed = steps.flatMap((s) => {
    let path = s.in;
    for (let n = 0; path && !isLoose(path) && n < 50; n++) {
      const parent = steps[parentOf(steps, path)];
      if (!parent) return [];
      if (pathChoices(parent).some((c) => pathOf(parent, c.key) === path)) break;
      const first = parent.type === "follow_gate" ? { key: "old" } : choices(parent).find((c) => c.action === "next");
      if (splits(parent) || !first || pathOf(parent, first.key) !== path) return [];
      path = parent.in;
    }
    return [at(s, path)];
  });
  return forest(placed).flatMap((x) => flat(x.nodes, x.path));
}
export const lost = (before: Step[], after: Step[]) => before.length - after.length;

/** The messages below the buttons of this step. */
export const below = (steps: Step[], i: number): number => {
  const count = (nodes: Node[]): number => nodes.reduce((n, x) => n + 1 + x.paths.reduce((m, p) => m + count(p.nodes), 0), 0);
  const s = steps[i];
  return pathChoices(s).reduce((n, c) => n + count(treeOf(steps, pathOf(s, c.key))), 0);
};

export const without = (steps: Step[], i: number) => tidy(steps.filter((_, j) => j !== i));
/** At the end of a path; without a path at the end of the conversation. */
export const append = (steps: Step[], step: Step, path?: string) => tidy([...steps, at(step, path)]);

/** Right before another message on the same path, or at the end of the path. */
export function insert(steps: Step[], step: Step, path?: string, before?: string): Step[] {
  const i = steps.findIndex((s) => !!before && s.id === before);
  return i < 0 ? append(steps, step, path) : tidy([...steps.slice(0, i), at(step, path), ...steps.slice(i)]);
}

/** One place up or down, as you see it on the screen: also into the path of a button, and out of it. Null when it can't. */
export function move(steps: Step[], i: number, d: -1 | 1): Step[] | null {
  const trees = forest(steps);
  type Spot = { list: Node[]; k: number; parent?: { node: Node; spot: Spot; p: number } };
  const find = (list: Node[], parent?: Spot["parent"]): Spot | null => {
    for (const [k, node] of list.entries()) {
      const spot = { list, k, parent };
      if (node.step === steps[i]) return spot;
      for (const [p, x] of node.paths.entries()) {
        const found = find(x.nodes, { node, spot, p });
        if (found) return found;
      }
    }
    return null;
  };
  const spot = trees.reduce<Spot | null>((found, x) => found ?? find(x.nodes), null);
  if (!spot) return null;
  const { list, k, parent } = spot;
  const next = list[k + d];
  if (!next && !parent) return null;
  const [node] = list.splice(k, 1);
  if (next?.paths.length) (d < 0 ? next.paths[next.paths.length - 1].nodes.push(node) : next.paths[0].nodes.unshift(node));
  else if (next) list.splice(k + d, 0, node);
  else {
    const other = parent!.node.paths[parent!.p + d];
    if (other) (d < 0 ? other.nodes.push(node) : other.nodes.unshift(node));
    else parent!.spot.list.splice(parent!.spot.k + (d < 0 ? 0 : 1), 0, node);
  }
  return trees.flatMap((x) => flat(x.nodes, x.path));
}

/** The steps someone on this path has had before, plus the rest of that path and what everyone gets after it. */
export function sameLine(steps: Step[], path?: string): Step[] {
  const lines = new Set<string | undefined>([path]);
  for (let p = path; p && !isLoose(p); ) {
    p = steps[parentOf(steps, p)]?.in;
    lines.add(p);
  }
  return steps.filter((s) => lines.has(s.in));
}

/* ---- the second and third button of a message */

export type WithButtons = Extract<Step, { type: "opening_dm" | "message" }>;
export function addButton(s: WithButtons): WithButtons {
  const more = s.more_buttons ?? [];
  const key = (["b", "c"] as const).find((k) => !more.some((b) => b.key === k));
  return key ? { ...s, more_buttons: [...more, { key, label: "", action: "next" }] } : s;
}
export const setButton = (s: WithButtons, key: string, patch: Partial<MoreButton>): WithButtons => ({ ...s, more_buttons: (s.more_buttons ?? []).map((b) => (b.key === key ? { ...b, ...patch } : b)) });

/** Takes one button away, with what is below it. Without the first one, the second takes its place and keeps its own messages. */
export function removeButton(steps: Step[], i: number, key: string): Step[] {
  const s = steps[i] as WithButtons;
  const more = s.more_buttons ?? [];
  if (key !== "a") return tidy(steps.map((x, j) => (j === i ? { ...s, more_buttons: more.filter((b) => b.key !== key) } : x)));
  const [second, ...rest] = more;
  if (!second) return tidy(steps.map((x, j) => (j === i ? ({ ...s, button_action: "none" } as Step) : x)));
  const first = { ...s, ...(s.type === "message" ? { link_label: second.label } : { button_label: second.label }), button_action: second.action, link_url: second.link_url, more_buttons: rest } as Step;
  const kids = new Set(flat(treeOf(steps, pathOf(s, "a"))).map((x) => x.id));
  return tidy(steps.filter((x) => !kids.has(x.id)).map((x) => (x.id === s.id ? first : x.in === pathOf(s, second.key) ? at(x, pathOf(s, "a")) : x)));
}

/**
 * Each answer gets its own messages. After the permission question, the email question is only for who said yes, so it moves along.
 * After the follow check, the first message ("Hey …") is for who already followed: who just did had a message, so they get a thank you.
 */
export function splitAnswers(steps: Step[], i: number): Step[] {
  const next = nextStep(steps, i);
  const gate = steps[i], hello = steps[next];
  if (gate.type === "follow_gate") {
    const split = steps.map((s, j) => (j === i ? ({ ...s, split: true } as Step) : j === next && s.type === "opening_dm" ? at(s, pathOf(gate, "old")) : s));
    if (hello?.type !== "opening_dm") return split;
    const link = buttonAction(hello) === "link";
    const thanks: Step = { type: "message", text: link ? "Thanks for following! 🙌 Here it is, tap the button to open it 👇" : "Thanks for following! 🙌", ...(link ? { button_action: "link", link_label: hello.button_label, link_url: hello.link_url } : { button_action: "none" }) };
    return append(split, thanks, pathOf(gate, "new"));
  }
  return steps.map((s, j) => (j === i ? ({ ...s, split: true } as Step) : j === next && s.type === "ask_email" ? at(s, pathOf(steps[i], "yes")) : s));
}

/* ---- branches */

export type BranchKind = "follow" | "button" | "email";
export type Place = { path?: string; before?: string };

/** The message right above this place on the same path, or -1. */
function above(steps: Step[], { path, before }: Place) {
  const line = steps.filter((s) => s.in === path), k = before ? line.findIndex((s) => s.id === before) : line.length;
  return k > 0 ? steps.indexOf(line[k - 1]) : -1;
}
const hasButtons = (s?: Step): s is WithButtons => s?.type === "opening_dm" || s?.type === "message";

/** In which ways the conversation can split at this place. */
export function branchKinds(steps: Step[], place: Place): BranchKind[] {
  const up = steps[above(steps, place)];
  const kinds: BranchKind[] = [];
  if (up?.type === "follow_gate" ? !up.split : !sameLine(steps, place.path).some((s) => s.type === "follow_gate")) kinds.push("follow");
  if (!hasButtons(up) || choices(up).length < BUTTONS_MAX) kinds.push("button");
  if (up?.type === "newsletter_optin" && !up.split) kinds.push("email");
  return kinds;
}

/**
 * Splits the conversation at this place. The message above gets the second way when it can, otherwise a new one comes in between.
 * After a follow check both ways begin with their own copy of the next message; what comes after that stays for everyone.
 */
export function addBranch(steps: Step[], place: Place, kind: BranchKind, make: (t: "follow_gate" | "message") => Step): Step[] {
  let all = steps, i = above(all, place);
  const fits = kind === "follow" ? all[i]?.type === "follow_gate" : kind === "email" ? all[i]?.type === "newsletter_optin" : hasButtons(all[i]);
  if (!fits) {
    const known = new Set(all.map((s) => s.id));
    const fresh = kind === "follow" ? make("follow_gate") : ({ ...make("message"), button_action: "next", link_label: "Option 1" } as Step);
    all = insert(all, fresh, place.path, place.before);
    i = all.findIndex((s) => !known.has(s.id));
  }
  const s = all[i], next = nextStep(all, i);
  if (kind === "email") return tidy(splitAnswers(all, i));
  if (kind === "follow") {
    const follow = all[next];
    if (!follow || follow.in !== s.in || !["message", "deliver"].includes(follow.type)) return tidy(splitAnswers(all, i));
    const ids = new Set(withBelow(all, new Set([follow.id!])));
    const split = all.map((x) => (x === s ? ({ ...s, split: true } as Step) : x === follow ? at(x, pathOf(s, "new")) : x));
    return tidy([...split, ...copyOf(all, ids, pathOf(s, "old")).map((x, k) => (k ? x : greet(x, s)))]);
  }
  const old = s as WithButtons, was = choices(old).length;
  const named = was ? old : ({ ...old, button_action: "next", ...(old.type === "message" ? { link_label: old.link_label || "Option 1" } : { button_label: old.button_label || "Option 1" }) } as WithButtons);
  // Two ways need two buttons that go on.
  let wide = named;
  while (choices(wide).filter((c) => c.action === "next").length < 2 || choices(wide).length === was) {
    const more = addButton(wide);
    if (more === wide) break;
    wide = more;
  }
  const names = new Set(choices(wide).map((c) => c.label));
  wide = { ...wide, more_buttons: wide.more_buttons?.map((b, k) => { if (b.label) return b; let n = k + 2; while (names.has(`Option ${n}`)) n++; names.add(`Option ${n}`); return { ...b, label: `Option ${n}` }; }) };
  const first = pathChoices(wide)[0];
  // What came next stays with the button that was there. A message that already split keeps everything where it is.
  const moved = first && !splits(s) && all[next]?.in === s.in ? all[next] : null;
  return tidy(all.map((x) => (x === s ? wide : x === moved ? at(x, pathOf(wide, first.key)) : x)));
}

/** Who already follows never got the first hello of the follow check, so their own first message says it. */
function greet(s: Step, gate: Step): Step {
  if (s.type !== "message" && s.type !== "deliver") return s;
  const name = /\{(first_name|name|username)\}/;
  if (gate.type !== "follow_gate" || !name.test(gate.text) || name.test(s.text)) return s;
  const text = `Hey {first_name}! 👋 ${s.text}`, button = buttonAction(s) !== "none";
  return textSize(text, button) > textLimit(button) ? s : { ...s, text };
}

/* ---- several messages at once */

/** These messages with everything below their buttons, in the order of the conversation. */
export function withBelow(steps: Step[], ids: Set<string>): string[] {
  const inside = (s: Step): boolean => {
    if (ids.has(s.id!)) return true;
    const parent = steps[parentOf(steps, s.in)];
    return !!parent && inside(parent);
  };
  return steps.filter(inside).map((s) => s.id!);
}

/** The chosen messages as one piece that begins on this path. What was below a chosen button stays below it. */
function piece(steps: Step[], ids: Set<string>, path?: string): Step[] {
  const place = (s: Step): string | undefined => {
    const parent = steps[parentOf(steps, s.in)];
    return !parent ? path : ids.has(parent.id!) ? s.in : place(parent);
  };
  return steps.filter((s) => ids.has(s.id!)).map((s) => at(s, place(s)));
}

/** The same piece again, with ids of its own. A second "First message" can't exist, so a copy of it is an ordinary message. */
function copyOf(steps: Step[], ids: Set<string>, path?: string, taken: Step[] = steps): Step[] {
  let max = Math.max(0, ...taken.map((s) => Number(/^s(\d+)$/.exec(s.id ?? "")?.[1] ?? 0)));
  const fresh = new Map([...ids].map((id) => [id, `s${++max}`]));
  return piece(steps, ids, path).map((s) => {
    const [parent, key] = (s.in ?? "").split(".");
    const own = { ...s, id: fresh.get(s.id!), ...(fresh.has(parent) && { in: `${fresh.get(parent)}.${key}` }) } as Step;
    if (own.type !== "opening_dm") return own;
    const { button_label, ...rest } = own;
    return { ...rest, type: "message", link_label: button_label, button_action: buttonAction(own) } as Step;
  });
}

/** A copy of the chosen messages, as a loose branch next to the conversation. */
export function duplicate(steps: Step[], ids: Set<string>): { steps: Step[]; copied: Set<string> } {
  const n = Math.max(0, ...looseRoots(steps).map((p) => Number(/\d+/.exec(p)![0]))) + 1;
  const copy = copyOf(steps, ids, `loose${n}.a`);
  return { steps: tidy([...steps, ...copy]), copied: new Set(copy.map((s) => s.id!)) };
}

/** Can the chosen messages go here? Not below themselves. */
export const canGo = (steps: Step[], ids: Set<string>, { path, before }: Place) => !(before && ids.has(before)) && !ids.has(steps[parentOf(steps, path)]?.id ?? "");

/** Takes the chosen messages out and puts them here, as one piece. */
export function moveTo(steps: Step[], ids: Set<string>, place: Place): Step[] {
  if (!canGo(steps, ids, place)) return steps;
  const rest = steps.filter((s) => !ids.has(s.id!)), own = piece(steps, ids, place.path);
  const i = rest.findIndex((s) => !!place.before && s.id === place.before);
  return tidy(i < 0 ? [...rest, ...own] : [...rest.slice(0, i), ...own, ...rest.slice(i)]);
}

/** The saved conversation and its loose branches as one list. An id that is used twice (after a change outside the editor) gets a new one. */
export function together(steps: Step[], loose: Step[]): Step[] {
  const live = tidy(steps), used = new Set(live.map((s) => s.id));
  if (!loose.some((s) => used.has(s.id))) return tidy([...live, ...loose]);
  return tidy([...live, ...looseRoots(loose).flatMap((path) => {
    const ids = new Set(loose.filter((s) => rootOf(loose, s.in) === path).map((s) => s.id!));
    const free = copyOf(loose, ids, path, [...live, ...loose]);
    live.push(...free); // so the next branch gets other ids
    return free;
  })]);
}
