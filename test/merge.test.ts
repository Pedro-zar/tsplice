import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeSource, parseMembers } from "../src/index.js";
import { loadFixtures } from "./support.js";

const merge = (base: string, ours: string, theirs: string, fileName = "x.ts") =>
  mergeSource({ fileName, base, ours, theirs });

const fn = (name: string, body = "return 1;"): string => `function ${name}() {\n  ${body}\n}\n`;

test("identical or one-sided inputs are returned without parsing", () => {
  const base = fn("a");
  const changed = fn("a") + "\n" + fn("b");
  assert.deepEqual(merge(base, changed, base), { text: changed, conflicts: 0, strategy: "trivial", decisions: [] });
  assert.equal(merge(base, base, changed).text, changed);
  assert.equal(merge(base, changed, changed).text, changed);
  // Even input that does not parse is fine on this path.
  assert.equal(merge("function (", "function (", "function ((").text, "function ((");
});

test("additions at the same position keep ours first, then theirs", () => {
  const base = fn("a") + "\n" + fn("z");
  const ours = fn("a") + "\n" + fn("mine") + "\n" + fn("z");
  const theirs = fn("a") + "\n" + fn("yours") + "\n" + fn("z");
  const result = merge(base, ours, theirs);
  assert.equal(result.strategy, "structural");
  assert.equal(result.conflicts, 0);
  assert.equal(result.text, [fn("a"), fn("mine"), fn("yours"), fn("z")].join("\n"));
});

test("an addition at the very top lands at the top", () => {
  const base = fn("a");
  const result = merge(base, base + "\n" + fn("end"), fn("start") + "\n" + base);
  assert.equal(result.text, [fn("start"), fn("a"), fn("end")].join("\n"));
});

test("the same declaration added identically on both sides appears once", () => {
  const base = fn("a");
  const both = base + "\n" + fn("shared");
  const result = merge(base, both + "\n" + fn("mine"), both);
  assert.equal(result.text, [fn("a"), fn("shared"), fn("mine")].join("\n"));
  assert.equal(result.decisions.find((decision) => decision.key === "function:shared")?.action, "added-both");
});

test("a deletion wins over an untouched copy, on either side", () => {
  const base = [fn("a"), fn("b"), fn("c")].join("\n");
  const without = [fn("a"), fn("c")].join("\n");
  const edited = [fn("a", "return 100;"), fn("b"), fn("c")].join("\n");
  const expected = [fn("a", "return 100;"), fn("c")].join("\n");
  assert.equal(merge(base, without, edited).text, expected);
  assert.equal(merge(base, edited, without).text, expected);
});

test("a deletion against an edit is a conflict that shows the edited version", () => {
  const base = [fn("a"), fn("b")].join("\n");
  const without = fn("a");
  const edited = [fn("a"), fn("b", "return 2;")].join("\n");

  const oursDeleted = merge(base, without, edited);
  assert.equal(oursDeleted.conflicts, 1);
  assert.match(oursDeleted.text, /<<<<<<< ours\n=======\n\nfunction b\(\) \{\n  return 2;\n\}\n>>>>>>> theirs\n$/);

  const theirsDeleted = merge(base, edited, without);
  assert.equal(theirsDeleted.conflicts, 1);
  assert.match(theirsDeleted.text, /<<<<<<< ours\n\nfunction b\(\) \{\n  return 2;\n\}\n=======\n>>>>>>> theirs\n$/);
});

test("a deletion is not blocked by a blank-line change next to the deleted declaration", () => {
  const base = [fn("a"), fn("b")].join("\n");
  const spaced = [fn("a"), "\n" + fn("b")].join("\n");
  assert.equal(merge(base, fn("a"), spaced).conflicts, 0);
  assert.equal(merge(base, fn("a"), spaced).text, fn("a"));
});

test("a reorder on one side is combined with edits and additions on the other", () => {
  const base = [fn("a"), fn("b"), fn("c")].join("\n");
  const reordered = [fn("c"), fn("a"), fn("b")].join("\n");
  const edited = [fn("a"), fn("b", "return 2;"), fn("c"), fn("d")].join("\n");
  const expected = [fn("c"), fn("d"), fn("a"), fn("b", "return 2;")].join("\n");
  assert.equal(merge(base, reordered, edited).text, expected);
  assert.equal(merge(base, edited, reordered).text, expected);
});

test("the same reorder on both sides is accepted", () => {
  const base = [fn("a"), fn("b"), fn("c")].join("\n");
  const ours = [fn("c"), fn("a"), fn("b", "return 2;")].join("\n");
  const theirs = [fn("c"), fn("a", "return 0;"), fn("b")].join("\n");
  const result = merge(base, ours, theirs);
  assert.equal(result.strategy, "structural");
  assert.equal(result.text, [fn("c"), fn("a", "return 0;"), fn("b", "return 2;")].join("\n"));
});

test("different reorders on each side fall back to a line merge", () => {
  const base = [fn("a"), fn("b"), fn("c")].join("\n");
  const result = merge(base, [fn("b"), fn("a"), fn("c")].join("\n"), [fn("a"), fn("c"), fn("b")].join("\n"));
  assert.equal(result.strategy, "line");
  assert.equal(result.fallbackReason, "both sides reordered declarations differently");
});

test("unnamed statements changed on one side only stay structural", () => {
  const base = "setup();\n\n" + fn("a") + "\nrun(1);\n";
  const ours = "setup();\n\n" + fn("a") + "\nrun(2);\n";
  const theirs = "setup();\n\n" + fn("a") + "\n" + fn("b") + "\nrun(1);\n";
  const result = merge(base, ours, theirs);
  assert.equal(result.strategy, "structural");
  assert.equal(result.conflicts, 0);
  assert.equal(result.text, "setup();\n\n" + fn("a") + "\n" + fn("b") + "\nrun(2);\n");
});

test("the same unnamed statement edited on both sides conflicts instead of being duplicated", () => {
  const result = merge("listen(1);\n", "listen(2);\n", "listen(3);\n");
  assert.equal(result.strategy, "structural");
  assert.equal(result.conflicts, 1);
  assert.equal(result.text, "<<<<<<< ours\nlisten(2);\n=======\nlisten(3);\n>>>>>>> theirs\n");
});

test("an unnamed statement edited on one side and replaced on the other is a conflict", () => {
  const base = fn("a") + "\nlisten(1);\n";
  const ours = fn("a") + "\nprepare();\nlisten(2);\n";
  const theirs = fn("a") + "\nlisten(3);\n";
  const result = merge(base, ours, theirs);
  assert.equal(result.strategy, "structural");
  assert.equal(result.conflicts, 1);
  assert.match(result.text, /prepare\(\);\nlisten\(2\);\n/);
  assert.match(result.text, /<<<<<<< ours\n=======\n\nlisten\(3\);\n>>>>>>> theirs\n$/);
});

test("unnamed statements that cannot be paired on either side fall back to a line merge", () => {
  const base = fn("a") + "\nlisten(1);\n";
  const ours = fn("a") + "\nprepare();\nlisten(2);\n";
  const theirs = fn("a") + "\ncheck();\nlisten(3);\n";
  const result = merge(base, ours, theirs);
  assert.equal(result.strategy, "line");
  assert.equal(result.fallbackReason, "both sides changed unnamed statements");
  assert.equal(result.conflicts, 1);
});

test("unsupported files and minified code use the line merge", () => {
  const json = merge('{\n  "a": 1\n}\n', '{\n  "a": 2\n}\n', '{\n  "a": 1,\n  "b": 1\n}\n', "data.json");
  assert.equal(json.strategy, "line");
  assert.equal(json.fallbackReason, "unsupported file type");

  const minified = merge("var a=1;var b=2;\n", "var a=1;var b=3;\n", "var a=2;var b=2;\n", "x.js");
  assert.equal(minified.strategy, "line");
  assert.match(minified.fallbackReason ?? "", /share a line/);
});

test("a version that does not parse sends the file to the line merge", () => {
  const base = "const a = 1;\n";
  const ours = "const a = 1;\nconst b = `\n";
  const theirs = "const a = 1;\nconst c = 3;\n";
  const result = merge(base, ours, theirs);
  assert.equal(result.strategy, "line");
  assert.equal(result.fallbackReason, "syntax errors in ours");
});

test("conflict markers honor the requested size and style", () => {
  const result = mergeSource(
    { fileName: "x.ts", base: fn("a"), ours: fn("a", "return 2;"), theirs: fn("a", "return 3;") },
    { markerSize: 10, style: "diff3" },
  );
  assert.equal(result.conflicts, 1);
  assert.equal(
    result.text,
    "function a() {\n<<<<<<<<<< ours\n  return 2;\n|||||||||| base\n  return 1;\n==========\n  return 3;\n>>>>>>>>>> theirs\n}\n",
  );
});

test("CRLF files keep CRLF everywhere", () => {
  const crlf = (text: string): string => text.replace(/\n/g, "\r\n");
  const base = crlf(fn("a"));
  const result = merge(base, base + crlf("\n" + fn("mine")), base + crlf("\n" + fn("yours")));
  assert.equal(result.conflicts, 0);
  assert.equal(result.text, crlf([fn("a"), fn("mine"), fn("yours")].join("\n")));
  assert.ok(!/[^\r]\n/.test(result.text));
});

test("a file without a final newline still gets declarations on separate lines", () => {
  const base = "const a = 1;";
  const result = merge(base, "const a = 1;\nconst b = 2;", "const a = 1;\nconst c = 3;");
  assert.equal(result.conflicts, 0);
  assert.equal(result.text, "const a = 1;\nconst b = 2;\nconst c = 3;");
});

test("swapping the sides never changes whether a fixture conflicts", () => {
  for (const fixture of loadFixtures()) {
    const forward = mergeSource(fixture);
    const backward = mergeSource({ ...fixture, ours: fixture.theirs, theirs: fixture.ours });
    assert.equal(backward.conflicts, forward.conflicts, fixture.name);
    assert.equal(backward.strategy, forward.strategy, fixture.name);
  }
});

test("every clean structural result parses", () => {
  for (const fixture of loadFixtures()) {
    const result = mergeSource(fixture);
    if (result.strategy !== "structural" || result.conflicts > 0) continue;
    assert.equal(parseMembers(fixture.fileName, result.text).syntaxErrors, 0, fixture.name);
  }
});
