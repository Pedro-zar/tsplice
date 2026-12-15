/**
 * Structural three-way merge of a TypeScript/JavaScript file.
 *
 * The file is treated as an ordered collection of named members (see
 * ts/members.ts). Each member is merged on its own, so two branches that add,
 * remove, move or edit different declarations never conflict, wherever those
 * declarations sit in the file. Text is only compared line by line inside a
 * member that both branches edited.
 *
 * Whenever the structural view is not trustworthy, the whole file falls back
 * to a plain line merge, which is what git would have done anyway.
 */

import { detectEol, mergeText, renderConflict, type MarkerOptions, type TextMergeResult } from "../text/diff3.js";
import { Interner, lcsPairs } from "../text/lcs.js";
import { mergeImportMembers } from "../ts/imports.js";
import { isAnonymous, isSupportedFile, parseMembers, type Member, type ParsedFile } from "../ts/members.js";

export interface MergeInput {
  /** Path of the file being merged. Only its extension is used. */
  fileName: string;
  base: string;
  ours: string;
  theirs: string;
}

export type MergeOptions = MarkerOptions;

export type Strategy = "trivial" | "structural" | "line";

export type Action =
  | "unchanged"
  | "ours"
  | "theirs"
  | "same-change"
  | "added-ours"
  | "added-theirs"
  | "added-both"
  | "deleted-ours"
  | "deleted-theirs"
  | "deleted-both"
  | "merged"
  | "merged-import"
  | "conflict";

export interface Decision {
  key: string;
  action: Action;
  conflicts: number;
}

export interface MergeResult {
  text: string;
  conflicts: number;
  strategy: Strategy;
  /** Why the structural merge was not used, when strategy is "line". */
  fallbackReason?: string;
  /** One entry per member, in output order, deleted members last. */
  decisions: Decision[];
}

interface Outcome {
  /** Text to emit, or null when the member is absent from the result. */
  text: string | null;
  action: Action;
  conflicts: number;
}

export function mergeSource(input: MergeInput, options: MergeOptions = {}): MergeResult {
  const { fileName, base, ours, theirs } = input;
  if (ours === theirs || theirs === base) return { text: ours, conflicts: 0, strategy: "trivial", decisions: [] };
  if (ours === base) return { text: theirs, conflicts: 0, strategy: "trivial", decisions: [] };

  const lineMerge = (reason: string): MergeResult => {
    const merged = mergeText(base, ours, theirs, options);
    return { ...merged, strategy: "line", fallbackReason: reason, decisions: [] };
  };

  if (!isSupportedFile(fileName)) return lineMerge("unsupported file type");

  const parsed = {
    base: parseMembers(fileName, base),
    ours: parseMembers(fileName, ours),
    theirs: parseMembers(fileName, theirs),
  };
  for (const [side, file] of Object.entries(parsed)) {
    if (file.syntaxErrors > 0) return lineMerge(`syntax errors in ${side}`);
    if (file.sharedLines) return lineMerge(`several statements share a line in ${side}`);
  }

  // Unnamed statements are identified by their text, so an edit looks like a
  // removal plus an addition. Where an edit can be recognized by position it
  // is paired with the statement it replaced. What is left is safe when one
  // side left the unnamed statements alone, and not when both sides changed
  // them: two different rewrites of one statement would both be kept.
  pairEditedStatements(parsed.base, parsed.ours);
  pairEditedStatements(parsed.base, parsed.theirs);
  const anonymous = {
    base: anonymousKeys(parsed.base),
    ours: anonymousKeys(parsed.ours),
    theirs: anonymousKeys(parsed.theirs),
  };
  if (
    !sameSet(anonymous.base, anonymous.ours) &&
    !sameSet(anonymous.base, anonymous.theirs) &&
    !sameSet(anonymous.ours, anonymous.theirs)
  ) {
    return lineMerge("both sides changed unnamed statements");
  }

  const structural = mergeStructure(parsed.base, parsed.ours, parsed.theirs, options);
  if (structural === null) return lineMerge("both sides reordered declarations differently");

  if (structural.conflicts === 0) {
    const check = parseMembers(fileName, structural.text);
    if (check.syntaxErrors > 0) return lineMerge("structural result did not parse");
  }
  return structural;
}

/**
 * Gives an edited unnamed statement the key of the statement it replaced.
 *
 * Between two declarations that `base` and `side` have in common, the same
 * number of unnamed statements removed and added is read as those statements
 * having been edited in place, in order.
 */
function pairEditedStatements(base: ParsedFile, side: ParsedFile): void {
  const interner = new Interner();
  const baseKeys = base.members.map((member) => member.key);
  const sideKeys = side.members.map((member) => member.key);
  const inBase = new Set(baseKeys);
  const inSide = new Set(sideKeys);
  const matches = lcsPairs(interner.intern(baseKeys), interner.intern(sideKeys));

  let baseFrom = 0;
  let sideFrom = 0;
  for (const [baseTo, sideTo] of [...matches, [base.members.length, side.members.length] as const]) {
    // Statements that merely moved exist on both sides and are left alone.
    const removed = base.members.slice(baseFrom, baseTo).filter((member) => isAnonymous(member) && !inSide.has(member.key));
    const added = side.members.slice(sideFrom, sideTo).filter((member) => isAnonymous(member) && !inBase.has(member.key));
    if (removed.length > 0 && removed.length === added.length) {
      removed.forEach((original, index) => {
        added[index]!.key = original.key;
      });
    }
    baseFrom = baseTo + 1;
    sideFrom = sideTo + 1;
  }
}

function anonymousKeys(file: ParsedFile): Set<string> {
  return new Set(file.members.filter(isAnonymous).map((member) => member.key));
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) if (!b.has(item)) return false;
  return true;
}

/** True when the keys present in both lists appear in the same order in both. */
function sameRelativeOrder(a: readonly string[], b: readonly string[]): boolean {
  const inA = new Set(a);
  const inB = new Set(b);
  const fromA = a.filter((key) => inB.has(key));
  const fromB = b.filter((key) => inA.has(key));
  return fromA.every((key, index) => key === fromB[index]);
}

function mergeStructure(
  base: ParsedFile,
  ours: ParsedFile,
  theirs: ParsedFile,
  options: MergeOptions,
): MergeResult | null {
  const eol = detectEol(ours.text.length > 0 ? ours.text : theirs.text);
  const baseOrder = base.members.map((member) => member.key);
  const oursOrder = ours.members.map((member) => member.key);
  const theirsOrder = theirs.members.map((member) => member.key);

  // The side that moved declarations around provides the skeleton of the
  // result. The other side's additions are slotted into it afterwards.
  let skeleton: readonly string[];
  let other: readonly string[];
  if (sameRelativeOrder(baseOrder, theirsOrder)) {
    [skeleton, other] = [oursOrder, theirsOrder];
  } else if (sameRelativeOrder(baseOrder, oursOrder)) {
    [skeleton, other] = [theirsOrder, oursOrder];
  } else if (sameRelativeOrder(oursOrder, theirsOrder)) {
    [skeleton, other] = [oursOrder, theirsOrder];
  } else {
    return null;
  }

  const inBase = new Map(base.members.map((member) => [member.key, member]));
  const inOurs = new Map(ours.members.map((member) => [member.key, member]));
  const inTheirs = new Map(theirs.members.map((member) => [member.key, member]));

  const outcomes = new Map<string, Outcome>();
  for (const key of new Set([...baseOrder, ...oursOrder, ...theirsOrder])) {
    outcomes.set(key, decide(inBase.get(key), inOurs.get(key), inTheirs.get(key), eol, options));
  }
  const survives = (key: string): boolean => outcomes.get(key)!.text !== null;

  const order = skeleton.filter(survives);
  const placed = new Set(order);
  const skeletonKeys = new Set(skeleton);
  const otherKeys = new Set(other);
  // A member only the skeleton side has: an addition of that side.
  const skeletonOnly = (key: string): boolean => !otherKeys.has(key) && !inBase.has(key);

  other.forEach((key, index) => {
    if (skeletonKeys.has(key) || !survives(key)) return;
    // Goes after the closest preceding member that made it into the result,
    // and after anything the skeleton side added at that same spot.
    let position = 0;
    for (let i = index - 1; i >= 0; i--) {
      if (placed.has(other[i]!)) {
        position = order.indexOf(other[i]!) + 1;
        break;
      }
    }
    while (position < order.length && skeletonOnly(order[position]!)) position++;
    order.splice(position, 0, key);
    placed.add(key);
  });

  const trailer = mergeTrivia(base.trailer, ours.trailer, theirs.trailer, options);
  let conflicts = trailer.conflicts;
  let text = "";
  const decisions: Decision[] = [];
  // Deleting the declarations at the top must not leave the file starting with
  // the blank lines that used to separate them from the next one.
  const trimTop = !startsWithBlankLine(ours.text) && !startsWithBlankLine(theirs.text);
  order.forEach((key, index) => {
    const outcome = outcomes.get(key)!;
    let part = outcome.text!;
    if (index === 0 && trimTop) part = part.replace(LEADING_BLANK_LINES, "");
    const last = index === order.length - 1 && trailer.text.length === 0;
    if (!last && part.length > 0 && !part.endsWith("\n")) part += eol;
    text += part;
    conflicts += outcome.conflicts;
    decisions.push({ key, action: outcome.action, conflicts: outcome.conflicts });
  });
  text += trailer.text;
  for (const [key, outcome] of outcomes) {
    if (outcome.text === null) decisions.push({ key, action: outcome.action, conflicts: 0 });
  }

  return { text, conflicts, strategy: "structural", decisions };
}

const LEADING_BLANK_LINES = /^(?:[ \t]*\r?\n)+/;

function startsWithBlankLine(text: string): boolean {
  return LEADING_BLANK_LINES.test(text);
}

function decide(
  base: Member | undefined,
  ours: Member | undefined,
  theirs: Member | undefined,
  eol: string,
  options: MergeOptions,
): Outcome {
  if (base && ours && theirs) {
    if (ours.text === base.text) {
      return { text: theirs.text, action: theirs.text === base.text ? "unchanged" : "theirs", conflicts: 0 };
    }
    if (theirs.text === base.text) return { text: ours.text, action: "ours", conflicts: 0 };
    if (ours.text === theirs.text) return { text: ours.text, action: "same-change", conflicts: 0 };
    return mergeContent(base, ours, theirs, options);
  }

  if (base && ours && !theirs) {
    if (onlySpacingChanged(base, ours)) return { text: null, action: "deleted-theirs", conflicts: 0 };
    const text = renderConflict({ base: base.text, ours: ours.text, theirs: "" }, eol, options);
    return { text, action: "conflict", conflicts: 1 };
  }
  if (base && !ours && theirs) {
    if (onlySpacingChanged(base, theirs)) return { text: null, action: "deleted-ours", conflicts: 0 };
    const text = renderConflict({ base: base.text, ours: "", theirs: theirs.text }, eol, options);
    return { text, action: "conflict", conflicts: 1 };
  }
  if (base) return { text: null, action: "deleted-both", conflicts: 0 };

  if (ours && theirs) {
    if (ours.text === theirs.text) return { text: ours.text, action: "added-both", conflicts: 0 };
    return mergeContent(null, ours, theirs, options);
  }
  if (ours) return { text: ours.text, action: "added-ours", conflicts: 0 };
  return { text: theirs!.text, action: "added-theirs", conflicts: 0 };
}

/** The statement is untouched and so are its comments; blank lines may differ. */
function onlySpacingChanged(base: Member, changed: Member): boolean {
  return changed.body === base.body && changed.lead.trim() === base.lead.trim();
}

/** Both sides have the member and their texts differ from each other. */
function mergeContent(base: Member | null, ours: Member, theirs: Member, options: MergeOptions): Outcome {
  const lead = mergeTrivia(base?.lead ?? "", ours.lead, theirs.lead, options);

  let body: TextMergeResult;
  let action: Action = "merged";
  const baseBody = base?.body ?? null;
  if (ours.body === theirs.body || theirs.body === baseBody) {
    body = { text: ours.body, conflicts: 0 };
  } else if (ours.body === baseBody) {
    body = { text: theirs.body, conflicts: 0 };
  } else {
    const structural =
      ours.kind === "import" && theirs.kind === "import" ? mergeImportMembers(base, ours, theirs) : null;
    if (structural !== null) {
      body = { text: structural, conflicts: 0 };
      action = "merged-import";
    } else {
      body = mergeText(baseBody ?? "", ours.body, theirs.body, options);
    }
  }

  const conflicts = lead.conflicts + body.conflicts;
  return { text: lead.text + body.text, action: conflicts > 0 ? "conflict" : action, conflicts };
}

/** Merges comments and blank lines. A difference in spacing alone is never a conflict. */
function mergeTrivia(base: string, ours: string, theirs: string, options: MergeOptions): TextMergeResult {
  if (ours === theirs || theirs === base) return { text: ours, conflicts: 0 };
  if (ours === base) return { text: theirs, conflicts: 0 };
  if (ours.trim() === theirs.trim()) return { text: ours, conflicts: 0 };
  return mergeText(base, ours, theirs, options);
}
