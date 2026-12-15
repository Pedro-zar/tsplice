import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { mergeSource } from "../src/index.js";
import { gitMergeFileConflicts, hasGit, loadFixtures } from "./support.js";

const fixtures = loadFixtures();

test("there are fixtures to run", () => {
  assert.ok(fixtures.length >= 10);
});

for (const fixture of fixtures) {
  test(`fixture ${fixture.name}: ${fixture.meta.description}`, () => {
    assert.ok(existsSync(fixture.expectedPath), "expected output is missing; run npm run fixtures:update");
    const result = mergeSource(fixture);
    assert.equal(result.text, readFileSync(fixture.expectedPath, "utf8"));
    assert.equal(result.conflicts, fixture.meta.conflicts);
    assert.equal(result.strategy, fixture.meta.strategy);
    assert.equal(result.fallbackReason ?? null, fixture.meta.fallbackReason ?? null);
  });
}

test("recorded git behavior still matches git merge-file", { skip: !hasGit() }, () => {
  for (const fixture of fixtures) {
    const conflicts = gitMergeFileConflicts(fixture.base, fixture.ours, fixture.theirs);
    assert.equal(conflicts > 0, fixture.meta.gitConflicts, fixture.name);
  }
});

test("tsplice never conflicts where git merges cleanly", { skip: !hasGit() }, () => {
  for (const fixture of fixtures) {
    if (fixture.meta.gitConflicts) continue;
    assert.equal(mergeSource(fixture).conflicts, 0, fixture.name);
  }
});

test("tsplice resolves fixtures that git cannot", () => {
  const resolved = fixtures.filter((fixture) => fixture.meta.gitConflicts && fixture.meta.conflicts === 0);
  assert.ok(resolved.length >= 8, `only ${resolved.length} fixtures show an improvement over git`);
});
