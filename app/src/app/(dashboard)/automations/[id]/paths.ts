import { buttonAction, choices, nextStep, parentOf, pathChoices, pathOf, splits, type Choice, type MoreButton, type Step } from "@/lib/types";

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
const flat = (nodes: Node[], path?: string): Step[] => nodes.flatMap((n) => [at(n.step, path), ...n.paths.flatMap((p) => flat(p.nodes, p.path))]);

/**
 * Puts every step in its place. When a message no longer splits, what was below its first button simply comes next. What was below a
 * button that is gone, is gone too: the editor asks first when that happens (lost).
 */
export function tidy(all: Step[]): Step[] {
  const steps = withIds(all);
  const placed = steps.flatMap((s) => {
    let path = s.in;
    for (let n = 0; path && n < 50; n++) {
      const parent = steps[parentOf(steps, path)];
      if (!parent) return [];
      if (pathChoices(parent).some((c) => pathOf(parent, c.key) === path)) break;
      const first = parent.type === "follow_gate" ? { key: "old" } : choices(parent).find((c) => c.action === "next");
      if (splits(parent) || !first || pathOf(parent, first.key) !== path) return [];
      path = parent.in;
    }
    return [at(s, path)];
  });
  return flat(treeOf(placed));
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
  const tree = treeOf(steps);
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
  const spot = find(tree);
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
  return flat(tree);
}

/** The steps someone on this path has had before, plus the rest of that path and what everyone gets after it. */
export function sameLine(steps: Step[], path?: string): Step[] {
  const lines = new Set<string | undefined>([path]);
  for (let p = path; p; ) {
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
