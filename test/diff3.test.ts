import assert from "node:assert/strict";
import { test } from "node:test";
import { diff3, mergeText, splitLines } from "../src/text/diff3.js";

const lines = (...items: string[]): string => items.map((item) => item + "\n").join("");

test("splitLines keeps terminators and a final unterminated line", () => {
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines("a\nb\n"), ["a\n", "b\n"]);
  assert.deepEqual(splitLines("a\r\nb"), ["a\r\n", "b"]);
  assert.equal(splitLines("x\n\ny").join(""), "x\n\ny");
});

test("changes on one side only are taken as they are", () => {
  const base = lines("a", "b", "c");
  const changed = lines("a", "B", "c", "d");
  assert.deepEqual(mergeText(base, changed, base), { text: changed, conflicts: 0 });
  assert.deepEqual(mergeText(base, base, changed), { text: changed, conflicts: 0 });
  assert.deepEqual(mergeText(base, changed, changed), { text: changed, conflicts: 0 });
});

test("non-overlapping edits from both sides are combined", () => {
  const base = lines("one", "two", "three", "four", "five");
  const ours = lines("ONE", "two", "three", "four", "five");
  const theirs = lines("one", "two", "three", "four", "FIVE", "six");
  assert.deepEqual(mergeText(base, ours, theirs), {
    text: lines("ONE", "two", "three", "four", "FIVE", "six"),
    conflicts: 0,
  });
});

test("a deletion and an unrelated insertion are combined", () => {
  const base = lines("a", "b", "c", "d", "e");
  const ours = lines("a", "c", "d", "e");
  const theirs = lines("a", "b", "c", "d", "x", "e");
  assert.equal(mergeText(base, ours, theirs).text, lines("a", "c", "d", "x", "e"));
});

test("overlapping edits produce one conflict with git-style markers", () => {
  const base = lines("a", "b", "c");
  const result = mergeText(base, lines("a", "ours", "c"), lines("a", "theirs", "c"));
  assert.equal(result.conflicts, 1);
  assert.equal(result.text, lines("a", "<<<<<<< ours", "ours", "=======", "theirs", ">>>>>>> theirs", "c"));
});

test("marker size, labels and diff3 style are configurable", () => {
  const result = mergeText(lines("a", "b"), lines("a", "x"), lines("a", "y"), {
    markerSize: 9,
    style: "diff3",
    labels: { ours: "HEAD", base: "ancestor", theirs: "feature" },
  });
  assert.equal(
    result.text,
    lines("a", "<<<<<<<<< HEAD", "x", "||||||||| ancestor", "b", "=========", "y", ">>>>>>>>> feature"),
  );
});

test("lines both sides agree on are kept out of the conflict", () => {
  const base = lines("start", "end");
  const ours = lines("start", "shared", "mine", "end");
  const theirs = lines("start", "shared", "yours", "end");
  const result = mergeText(base, ours, theirs);
  assert.equal(result.conflicts, 1);
  assert.equal(
    result.text,
    lines("start", "shared", "<<<<<<< ours", "mine", "=======", "yours", ">>>>>>> theirs", "end"),
  );
});

test("CRLF line endings are preserved, including in markers", () => {
  const crlf = (...items: string[]): string => items.map((item) => item + "\r\n").join("");
  const merged = mergeText(crlf("a", "b", "c", "d"), crlf("A", "b", "c", "d"), crlf("a", "b", "c", "D"));
  assert.deepEqual(merged, { text: crlf("A", "b", "c", "D"), conflicts: 0 });

  const conflict = mergeText(crlf("a"), crlf("x"), crlf("y"));
  assert.equal(conflict.text, crlf("<<<<<<< ours", "x", "=======", "y", ">>>>>>> theirs"));
});

test("a missing final newline does not glue a marker to the content", () => {
  const result = mergeText("a\nb", "a\nx", "a\ny");
  assert.equal(result.conflicts, 1);
  assert.equal(result.text, lines("a", "<<<<<<< ours", "x", "=======", "y", ">>>>>>> theirs"));
});

test("diff3 chunks cover every line of a clean merge exactly once", () => {
  const base = splitLines(lines("1", "2", "3", "4", "5", "6"));
  const ours = splitLines(lines("0", "1", "2", "4", "5", "6"));
  const theirs = splitLines(lines("1", "2", "3", "4", "5", "six", "7"));
  const chunks = diff3(base, ours, theirs);
  assert.ok(chunks.every((chunk) => chunk.type === "stable"));
  assert.equal(chunks.flatMap((chunk) => (chunk.type === "stable" ? chunk.lines : [])).join(""), lines("0", "1", "2", "4", "5", "six", "7"));
});
