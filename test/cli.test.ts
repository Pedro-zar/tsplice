import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CLI, ROOT, loadFixtures, tempDir } from "./support.js";

function run(args: string[], cwd = ROOT) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function fixturePaths(name: string): { base: string; ours: string; theirs: string; expected: string } {
  const fixture = loadFixtures().find((candidate) => candidate.name === name);
  assert.ok(fixture, `fixture ${name}`);
  const extension = fixture.fileName.slice("ours".length);
  return {
    base: join(fixture.dir, `base${extension}`),
    ours: join(fixture.dir, `ours${extension}`),
    theirs: join(fixture.dir, `theirs${extension}`),
    expected: readFileSync(fixture.expectedPath, "utf8"),
  };
}

test("merge prints a clean result and exits 0", () => {
  const paths = fixturePaths("add-functions-same-spot");
  const result = run(["merge", paths.base, paths.ours, paths.theirs]);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, paths.expected);
  assert.equal(result.stderr, "");
});

test("merge exits 1 when conflicts remain", () => {
  const paths = fixturePaths("edit-same-line");
  const result = run(["merge", paths.base, paths.ours, paths.theirs]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, paths.expected);
});

test("merge --output writes a file and --json reports decisions on stderr", () => {
  const paths = fixturePaths("import-bindings");
  const output = join(tempDir(), "merged.ts");
  const result = run(["merge", paths.base, paths.ours, paths.theirs, "--output", output, "--json"]);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.equal(readFileSync(output, "utf8"), paths.expected);
  const report = JSON.parse(result.stderr) as { strategy: string; decisions: { key: string; action: string }[] };
  assert.equal(report.strategy, "structural");
  assert.ok(report.decisions.some((decision) => decision.key === "import:express" && decision.action === "merged-import"));
});

test("merge --path chooses the parser when file names carry no extension", () => {
  const paths = fixturePaths("add-functions-same-spot");
  const dir = tempDir();
  for (const side of ["base", "ours", "theirs"] as const) writeFileSync(join(dir, side), readFileSync(paths[side]));
  const untyped = run(["merge", "base", "ours", "theirs"], dir);
  assert.equal(untyped.status, 1, "without a known extension the line merge conflicts");
  const typed = run(["merge", "base", "ours", "theirs", "--path", "src/math.ts"], dir);
  assert.equal(typed.status, 0);
  assert.equal(typed.stdout, paths.expected);
});

test("usage errors exit 2 and explain themselves", () => {
  const missing = run(["merge", "only-one"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /exactly three files/);
  assert.equal(run(["frobnicate"]).status, 2);
  assert.equal(run(["merge", "a", "b", "c", "--marker-size", "zero"]).status, 2);
  const unreadable = run(["merge", "nope-a.ts", "nope-b.ts", "nope-c.ts"]);
  assert.equal(unreadable.status, 2);
  assert.match(unreadable.stderr, /ENOENT/);
});

test("--help and --version", () => {
  const help = run(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /tsplice merge <base> <ours> <theirs>/);
  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^\d+\.\d+\.\d+\n$/);
});
