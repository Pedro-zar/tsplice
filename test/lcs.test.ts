import assert from "node:assert/strict";
import { test } from "node:test";
import { lcsPairs } from "../src/text/lcs.js";

/** Reference LCS length by dynamic programming. */
function lcsLength(a: number[], b: number[]): number {
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      table[i]![j] = a[i - 1] === b[j - 1] ? table[i - 1]![j - 1]! + 1 : Math.max(table[i - 1]![j]!, table[i]![j - 1]!);
    }
  }
  return table[a.length]![b.length]!;
}

/** Small deterministic generator so failures are reproducible. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("lcsPairs handles empty and identical inputs", () => {
  assert.deepEqual(lcsPairs([], []), []);
  assert.deepEqual(lcsPairs([1, 2], []), []);
  assert.deepEqual(lcsPairs([], [1, 2]), []);
  assert.deepEqual(lcsPairs([1, 2, 3], [1, 2, 3]), [[0, 0], [1, 1], [2, 2]]);
});

test("lcsPairs finds insertions and deletions", () => {
  assert.deepEqual(lcsPairs([1, 2, 3], [1, 9, 2, 3]), [[0, 0], [1, 2], [2, 3]]);
  assert.deepEqual(lcsPairs([1, 2, 3, 4], [1, 4]), [[0, 0], [3, 1]]);
  assert.deepEqual(lcsPairs([1, 2], [3, 4]), []);
});

test("lcsPairs returns a longest, strictly increasing matching on random inputs", () => {
  const random = rng(20261214);
  for (let round = 0; round < 500; round++) {
    const alphabet = 2 + Math.floor(random() * 6);
    const make = (): number[] =>
      Array.from({ length: Math.floor(random() * 40) }, () => Math.floor(random() * alphabet));
    const a = make();
    const b = make();
    const pairs = lcsPairs(a, b);

    assert.equal(pairs.length, lcsLength(a, b), `length for ${JSON.stringify([a, b])}`);
    pairs.forEach(([i, j], index) => {
      assert.equal(a[i], b[j]);
      if (index > 0) {
        assert.ok(i > pairs[index - 1]![0]);
        assert.ok(j > pairs[index - 1]![1]);
      }
    });
  }
});
