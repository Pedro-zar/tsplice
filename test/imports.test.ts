import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeImportMembers } from "../src/ts/imports.js";
import { parseMembers, type Member } from "../src/ts/members.js";

function member(source: string): Member {
  const [first] = parseMembers("x.ts", source).members;
  assert.ok(first, "source has a statement");
  return first;
}

/** Merges three single-import sources; base may be null for add/add. */
function merge(base: string | null, ours: string, theirs: string): string | null {
  return mergeImportMembers(base === null ? null : member(base), member(ours), member(theirs));
}

test("named bindings added on both sides are united", () => {
  assert.equal(
    merge(`import { a } from "m";\n`, `import { a, b } from "m";\n`, `import { a, c } from "m";\n`),
    `import { a, b, c } from "m";\n`,
  );
});

test("a binding removed on one side stays removed", () => {
  assert.equal(
    merge(`import { a, b, c } from "m";\n`, `import { a, c } from "m";\n`, `import { a, b, c, d } from "m";\n`),
    `import { a, c, d } from "m";\n`,
  );
});

test("an unsorted list keeps our order and appends their additions", () => {
  assert.equal(
    merge(`import { z, a } from "m";\n`, `import { z, a, m } from "m";\n`, `import { z, a, b } from "m";\n`),
    `import { z, a, m, b } from "m";\n`,
  );
});

test("default and namespace bindings merge as single values", () => {
  assert.equal(
    merge(`import { a } from "m";\n`, `import d, { a } from "m";\n`, `import { a, b } from "m";\n`),
    `import d, { a, b } from "m";\n`,
  );
  assert.equal(merge(`import d from "m";\n`, `import d1 from "m";\n`, `import d2 from "m";\n`), null);
  assert.equal(merge(`import d from "m";\n`, `import d, * as ns from "m";\n`, `import d, { a } from "m";\n`), null);
});

test("aliases and inline type modifiers are part of a binding's identity", () => {
  assert.equal(
    merge(`import { a } from "m";\n`, `import { a, b as bee } from "m";\n`, `import { a, type T } from "m";\n`),
    `import { a, b as bee, type T } from "m";\n`,
  );
});

test("formatting follows ours: quotes, semicolons, brace spacing, multi-line layout", () => {
  assert.equal(
    merge(`import {a} from 'm'\n`, `import {a, b} from 'm'\n`, `import {a, c} from 'm'\n`),
    `import {a, b, c} from 'm'\n`,
  );
  assert.equal(
    merge(
      `import {\n    a,\n} from "m";\n`,
      `import {\n    a,\n    b,\n} from "m";\n`,
      `import { a, c } from "m";\n`,
    ),
    `import {\n    a,\n    b,\n    c,\n} from "m";\n`,
  );
});

test("the trailing comment and line ending of ours are kept", () => {
  assert.equal(
    merge(`import { a } from "m"; // core\r\n`, `import { a, b } from "m"; // core\r\n`, `import { a, c } from "m"; // core\r\n`),
    `import { a, b, c } from "m"; // core\r\n`,
  );
});

test("imports added independently on both sides are united", () => {
  assert.equal(merge(null, `import { a } from "m";\n`, `import { b } from "m";\n`), `import { a, b } from "m";\n`);
  assert.equal(merge(null, `import d from "m";\n`, `import { b } from "m";\n`), `import d, { b } from "m";\n`);
  assert.equal(merge(null, `import d1 from "m";\n`, `import d2 from "m";\n`), null);
});

test("removing every binding leaves a side-effect import", () => {
  assert.equal(
    merge(`import { a, b } from "m";\n`, `import { a } from "m";\n`, `import { b } from "m";\n`),
    `import "m";\n`,
  );
});

test("import attributes are carried over", () => {
  assert.equal(
    merge(
      `import { a } from "./data.json" with { type: "json" };\n`,
      `import { a, b } from "./data.json" with { type: "json" };\n`,
      `import { a, c } from "./data.json" with { type: "json" };\n`,
    ),
    `import { a, b, c } from "./data.json" with { type: "json" };\n`,
  );
});

test("declarations with inner comments are left to the line merge", () => {
  assert.equal(
    merge(`import { a } from "m";\n`, `import { a, /* new */ b } from "m";\n`, `import { a, c } from "m";\n`),
    null,
  );
  // A URL-like specifier is not mistaken for a comment.
  assert.equal(
    merge(`import { a } from "https://x.test/m";\n`, `import { a, b } from "https://x.test/m";\n`, `import { a, c } from "https://x.test/m";\n`),
    `import { a, b, c } from "https://x.test/m";\n`,
  );
});
