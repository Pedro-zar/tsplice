import assert from "node:assert/strict";
import { test } from "node:test";
import { isSupportedFile, parseMembers } from "../src/ts/members.js";
import { loadFixtures } from "./support.js";

const keys = (fileName: string, text: string): string[] => parseMembers(fileName, text).members.map((member) => member.key);

test("supported extensions", () => {
  for (const name of ["a.ts", "a.tsx", "a.js", "a.jsx", "a.mts", "a.cts", "a.mjs", "a.cjs", "DIR/B.TS"]) {
    assert.ok(isSupportedFile(name), name);
  }
  for (const name of ["a.json", "a.md", "Makefile", "a.d", "a.css"]) assert.ok(!isSupportedFile(name), name);
});

test("every kind of top-level declaration gets a readable key", () => {
  const source = [
    `import fs from "node:fs";`,
    `import type { A } from "./a";`,
    `import legacy = require("legacy");`,
    `export function run() {}`,
    `export default class Service {}`,
    `interface Options { verbose: boolean }`,
    `type Id = string;`,
    `enum Color { Red }`,
    `namespace Internal { export const x = 1; }`,
    `const a = 1, b = 2;`,
    `const { c, d: [e] } = obj;`,
    `export { a, b };`,
    `export * from "./other";`,
    `export = run;`,
  ].join("\n");
  assert.deepEqual(keys("x.ts", source), [
    "import:node:fs",
    "import:./a (type)",
    "import-equals:legacy",
    "function:run",
    "class:Service",
    "interface:Options",
    "type:Id",
    "enum:Color",
    "namespace:Internal",
    "variable:a,b",
    "variable:c,e",
    "export:a,b",
    "export:from ./other",
    "export-equals:default",
  ]);
});

test("unnamed statements are keyed by their text, ignoring whitespace", () => {
  const [first] = keys("x.js", "app.listen(3000);\n");
  const [second] = keys("x.js", "app.listen(\n  3000\n);\n");
  const [third] = keys("x.js", "app.listen(4000);\n");
  assert.match(first!, /^statement:[0-9a-f]{12}$/);
  assert.equal(first, second);
  assert.notEqual(first, third);
});

test("repeated names are numbered in order of appearance", () => {
  const source = "function f(a: string): void;\nfunction f(a: number): void;\nfunction f(a: unknown): void {}\n";
  assert.deepEqual(keys("x.ts", source), ["function:f", "function:f#2", "function:f#3"]);
});

test("a member owns its leading comments and its trailing same-line comment", () => {
  const source = "// header\n\nconst a = 1; // first\n\n/** Doc. */\nfunction f() {}\n// footer\n";
  const file = parseMembers("x.ts", source);
  assert.deepEqual(
    file.members.map((member) => [member.lead, member.body]),
    [
      ["// header\n\n", "const a = 1; // first\n"],
      ["\n/** Doc. */\n", "function f() {}\n"],
    ],
  );
  assert.equal(file.trailer, "// footer\n");
});

test("splitting is lossless for every fixture file", () => {
  for (const fixture of loadFixtures()) {
    for (const text of [fixture.base, fixture.ours, fixture.theirs]) {
      const file = parseMembers(fixture.fileName, text);
      const rebuilt = file.members.map((member) => member.text).join("") + file.trailer;
      assert.equal(rebuilt, text, fixture.name);
      for (const member of file.members) assert.equal(member.lead + member.body, member.text);
    }
  }
});

test("splitting is lossless without a final newline, with CRLF, and for empty files", () => {
  for (const text of ["const a = 1;\nconst b = 2;", "const a = 1;\r\n\r\nconst b = 2;\r\n", "", "// only a comment\n"]) {
    const file = parseMembers("x.ts", text);
    assert.equal(file.members.map((member) => member.text).join("") + file.trailer, text);
  }
});

test("syntax errors and shared lines are reported", () => {
  assert.equal(parseMembers("x.ts", "function ok() {}\n").syntaxErrors, 0);
  assert.ok(parseMembers("x.ts", "function broken( {\n").syntaxErrors > 0);
  assert.equal(parseMembers("x.ts", "const a = 1;\nconst b = 2;\n").sharedLines, false);
  assert.equal(parseMembers("x.ts", "const a = 1; const b = 2;\n").sharedLines, true);
});

test("TSX is parsed as TSX and plain TS rejects JSX", () => {
  const jsx = "export const el = <div>hi</div>;\n";
  assert.equal(parseMembers("x.tsx", jsx).syntaxErrors, 0);
  assert.ok(parseMembers("x.ts", jsx).syntaxErrors > 0);
});
