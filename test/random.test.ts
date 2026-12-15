import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeSource } from "../src/index.js";

/**
 * Model-based test. A file is a list of functions; each side applies random
 * edits, deletions and insertions to its own share of them. Because the two
 * shares never overlap, the correct merge is known: apply both sets of
 * operations to the base. The structural merge must produce exactly that,
 * without conflicts, for every generated case.
 */

interface Fn {
  name: string;
  value: number;
}

type Op = { kind: "edit"; value: number } | { kind: "delete" } | { kind: "insertAfter"; added: Fn };

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function render(functions: readonly Fn[]): string {
  return functions
    .map(({ name, value }, index) => `${index > 0 ? "\n" : ""}export function ${name}(): number {\n  return ${value};\n}\n`)
    .join("");
}

function apply(base: readonly Fn[], ops: ReadonlyMap<string, Op>): Fn[] {
  const out: Fn[] = [];
  for (const fn of base) {
    const op = ops.get(fn.name);
    if (op?.kind === "delete") continue;
    out.push(op?.kind === "edit" ? { name: fn.name, value: op.value } : fn);
    if (op?.kind === "insertAfter") out.push(op.added);
  }
  return out;
}

test("independent edits on each side always merge to the combined result", () => {
  const random = rng(4242);
  const pick = (n: number): number => Math.floor(random() * n);
  let checked = 0;

  for (let round = 0; round < 400; round++) {
    const size = 2 + pick(12);
    const base: Fn[] = Array.from({ length: size }, (_, index) => ({ name: `f${index}`, value: index }));
    const ours = new Map<string, Op>();
    const theirs = new Map<string, Op>();

    base.forEach((fn, index) => {
      const roll = random();
      if (roll < 0.4) return;
      const side = roll < 0.7 ? ours : theirs;
      const tag = side === ours ? "Ours" : "Theirs";
      const choice = pick(3);
      if (choice === 0) side.set(fn.name, { kind: "edit", value: 1000 + round });
      else if (choice === 1) side.set(fn.name, { kind: "delete" });
      else side.set(fn.name, { kind: "insertAfter", added: { name: `added${tag}${index}`, value: -index } });
    });
    if (ours.size === 0 || theirs.size === 0) continue;

    const expected = render(apply(base, new Map([...ours, ...theirs])));
    const result = mergeSource({
      fileName: "model.ts",
      base: render(base),
      ours: render(apply(base, ours)),
      theirs: render(apply(base, theirs)),
    });

    const context = `round ${round}: ours=${JSON.stringify([...ours])} theirs=${JSON.stringify([...theirs])}`;
    assert.equal(result.strategy, "structural", context);
    assert.equal(result.conflicts, 0, context);
    assert.equal(result.text, expected, context);
    checked++;
  }
  assert.ok(checked > 200, `only ${checked} cases were generated`);
});
