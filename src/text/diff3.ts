/**
 * Line-based three-way merge (diff3).
 *
 * This is the fallback used whenever the structural merge cannot or should not
 * decide: inside a declaration both sides edited, for file types tsplice does
 * not parse, and for files with syntax errors.
 */

import { Interner, lcsPairs } from "./lcs.js";

export interface StableChunk {
  type: "stable";
  lines: string[];
}

export interface ConflictChunk {
  type: "conflict";
  base: string[];
  ours: string[];
  theirs: string[];
}

export type Chunk = StableChunk | ConflictChunk;

export interface MarkerOptions {
  /** Number of marker characters, 7 by default (git passes this as %L). */
  markerSize?: number;
  /** "merge" shows ours/theirs, "diff3" also shows the base section. */
  style?: "merge" | "diff3";
  labels?: { ours?: string; base?: string; theirs?: string };
}

export interface TextMergeResult {
  text: string;
  conflicts: number;
}

/** Splits text into lines, keeping each line terminator attached to its line. */
export function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lines.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

export function detectEol(text: string): "\n" | "\r\n" {
  const index = text.indexOf("\n");
  return index > 0 && text.charCodeAt(index - 1) === 13 ? "\r\n" : "\n";
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** For each base line, the index of the matching line in `other`, or -1. */
function matchMap(base: Int32Array, other: Int32Array): Int32Array {
  const map = new Int32Array(base.length).fill(-1);
  for (const [i, j] of lcsPairs(base, other)) map[i] = j;
  return map;
}

export function diff3(
  base: readonly string[],
  ours: readonly string[],
  theirs: readonly string[],
): Chunk[] {
  const interner = new Interner();
  const baseIds = interner.intern(base);
  const toOurs = matchMap(baseIds, interner.intern(ours));
  const toTheirs = matchMap(baseIds, interner.intern(theirs));

  const chunks: Chunk[] = [];
  const pushStable = (lines: readonly string[]): void => {
    if (lines.length === 0) return;
    const last = chunks[chunks.length - 1];
    if (last && last.type === "stable") last.lines.push(...lines);
    else chunks.push({ type: "stable", lines: [...lines] });
  };

  const resolve = (b: string[], o: string[], t: string[]): void => {
    if (sameLines(o, b)) return pushStable(t);
    if (sameLines(t, b)) return pushStable(o);
    if (sameLines(o, t)) return pushStable(o);

    // Both sides changed the region differently. Lines that both sides agree
    // on at the edges of the region are not part of the disagreement.
    let head = 0;
    while (head < o.length && head < t.length && o[head] === t[head]) head++;
    let tail = 0;
    while (
      tail < o.length - head &&
      tail < t.length - head &&
      o[o.length - 1 - tail] === t[t.length - 1 - tail]
    ) {
      tail++;
    }
    pushStable(o.slice(0, head));
    chunks.push({
      type: "conflict",
      base: b,
      ours: o.slice(head, o.length - tail),
      theirs: t.slice(head, t.length - tail),
    });
    pushStable(o.slice(o.length - tail));
  };

  let b = 0;
  let o = 0;
  let t = 0;
  for (;;) {
    // Lines present, in step, in all three versions.
    let run = 0;
    while (b + run < base.length && toOurs[b + run] === o + run && toTheirs[b + run] === t + run) {
      run++;
    }
    if (run > 0) {
      pushStable(base.slice(b, b + run));
      b += run;
      o += run;
      t += run;
      continue;
    }
    if (b >= base.length && o >= ours.length && t >= theirs.length) break;

    // Unstable region: runs up to the next base line that survives on both sides.
    let nextB = b;
    while (nextB < base.length && (toOurs[nextB]! < 0 || toTheirs[nextB]! < 0)) nextB++;
    const nextO = nextB < base.length ? toOurs[nextB]! : ours.length;
    const nextT = nextB < base.length ? toTheirs[nextB]! : theirs.length;
    resolve(base.slice(b, nextB), ours.slice(o, nextO), theirs.slice(t, nextT));
    b = nextB;
    o = nextO;
    t = nextT;
  }
  return chunks;
}

/** Renders one conflict as git-style marker lines. */
export function renderConflict(
  sides: { base: string; ours: string; theirs: string },
  eol: string,
  options: MarkerOptions = {},
): string {
  const size = options.markerSize && options.markerSize > 0 ? options.markerSize : 7;
  const labels = options.labels ?? {};
  const terminated = (text: string): string =>
    text.length === 0 || text.endsWith("\n") ? text : text + eol;

  let out = "<".repeat(size) + " " + (labels.ours ?? "ours") + eol;
  out += terminated(sides.ours);
  if (options.style === "diff3") {
    out += "|".repeat(size) + " " + (labels.base ?? "base") + eol;
    out += terminated(sides.base);
  }
  out += "=".repeat(size) + eol;
  out += terminated(sides.theirs);
  out += ">".repeat(size) + " " + (labels.theirs ?? "theirs") + eol;
  return out;
}

export function renderChunks(chunks: readonly Chunk[], eol: string, options: MarkerOptions = {}): TextMergeResult {
  let text = "";
  let conflicts = 0;
  for (const chunk of chunks) {
    if (chunk.type === "stable") {
      text += chunk.lines.join("");
      continue;
    }
    conflicts++;
    // A marker must start on its own line.
    if (text.length > 0 && !text.endsWith("\n")) text += eol;
    text += renderConflict(
      { base: chunk.base.join(""), ours: chunk.ours.join(""), theirs: chunk.theirs.join("") },
      eol,
      options,
    );
  }
  return { text, conflicts };
}

/** Three-way merge of whole texts, line by line. */
export function mergeText(base: string, ours: string, theirs: string, options: MarkerOptions = {}): TextMergeResult {
  if (ours === theirs || theirs === base) return { text: ours, conflicts: 0 };
  if (ours === base) return { text: theirs, conflicts: 0 };
  const chunks = diff3(splitLines(base), splitLines(ours), splitLines(theirs));
  return renderChunks(chunks, detectEol(ours.length > 0 ? ours : theirs), options);
}
