/**
 * Longest common subsequence over integer sequences.
 *
 * Callers intern their items (lines, keys) to integers first, so comparing two
 * items is a single number comparison. The search is Myers' O(ND) algorithm
 * with the usual common prefix/suffix trimming.
 */

/** A matched pair: index in `a`, index in `b`. */
export type Pair = readonly [number, number];

/**
 * Upper bound on the edit distance explored in the middle section. Memory use
 * grows with the square of the distance, so two inputs that have almost
 * nothing in common are reported as sharing only their prefix and suffix.
 */
export const MAX_EDIT_DISTANCE = 6000;

export function lcsPairs(a: ArrayLike<number>, b: ArrayLike<number>): Pair[] {
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const pairs: Pair[] = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);
  for (const pair of myers(a, start, endA, b, start, endB)) pairs.push(pair);
  for (let i = endA, j = endB; i < a.length; i++, j++) pairs.push([i, j]);
  return pairs;
}

function myers(
  a: ArrayLike<number>,
  a0: number,
  a1: number,
  b: ArrayLike<number>,
  b0: number,
  b1: number,
): Pair[] {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 || m === 0) return [];

  const max = Math.min(n + m, MAX_EDIT_DISTANCE);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  // trace[d] is the window of `v` for diagonals -d-1..d+1 as it was before round d.
  const trace: Int32Array[] = [];
  let found = -1;

  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)) {
        x = v[offset + k + 1]!;
      } else {
        x = v[offset + k - 1]! + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break outer;
      }
    }
  }
  if (found < 0) return [];

  const out: Pair[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const snapshot = trace[d]!;
    const at = (k: number): number => snapshot[k + d + 1]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      out.push([a0 + x, b0 + y]);
    }
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    out.push([a0 + x, b0 + y]);
  }
  out.reverse();
  return out;
}

/** Interns arbitrary strings to dense integer ids shared across sequences. */
export class Interner {
  private readonly ids = new Map<string, number>();

  intern(items: readonly string[]): Int32Array {
    const out = new Int32Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      let id = this.ids.get(item);
      if (id === undefined) {
        id = this.ids.size;
        this.ids.set(item, id);
      }
      out[i] = id;
    }
    return out;
  }
}
