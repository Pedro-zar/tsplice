import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { install } from "../src/git/driver.js";
import { CLI, git, hasGit, loadFixtures, tempDir, tryGit } from "./support.js";

const skip = !hasGit();

/**
 * Builds a repository where `main` holds the fixture's "ours" version and
 * `feature` holds "theirs", both branching from the base version.
 */
function repositoryFor(fixtureName: string, withDriver: boolean): { dir: string; file: string; expected: string } {
  const fixture = loadFixtures().find((candidate) => candidate.name === fixtureName);
  assert.ok(fixture, `fixture ${fixtureName}`);
  const dir = tempDir("tsplice-repo-");
  const file = `src${fixture.fileName.slice("ours".length)}`;

  git(dir, "init", "--quiet");
  if (withDriver) install({ cliPath: CLI, cwd: dir });
  writeFileSync(join(dir, file), fixture.base);
  git(dir, "add", "--all");
  git(dir, "commit", "--quiet", "-m", "base");
  git(dir, "checkout", "--quiet", "-b", "feature");
  writeFileSync(join(dir, file), fixture.theirs);
  git(dir, "commit", "--quiet", "-am", "theirs");
  git(dir, "checkout", "--quiet", "main");
  writeFileSync(join(dir, file), fixture.ours);
  git(dir, "commit", "--quiet", "-am", "ours");

  return { dir, file, expected: readFileSync(fixture.expectedPath, "utf8") };
}

test("install registers the driver and is idempotent", { skip }, () => {
  const dir = tempDir("tsplice-repo-");
  git(dir, "init", "--quiet");
  writeFileSync(join(dir, ".gitattributes"), "*.png binary");

  const first = install({ cliPath: CLI, cwd: dir });
  assert.equal(git(dir, "config", "merge.tsplice.driver").trim(), first.driverCommand);
  assert.match(first.driverCommand, /driver %O %A %B %L %P$/);
  assert.ok(first.addedPatterns.includes("*.ts merge=tsplice"));
  assert.match(readFileSync(join(dir, ".gitattributes"), "utf8"), /^\*\.png binary\n\*\.ts merge=tsplice\n/);

  const second = install({ cliPath: CLI, cwd: dir });
  assert.deepEqual(second.addedPatterns, []);
  assert.equal(git(dir, "check-attr", "merge", "--", "a/b.tsx").trim(), "a/b.tsx: merge: tsplice");
});

test("git merge conflicts without the driver and merges cleanly with it", { skip }, () => {
  const plain = repositoryFor("import-bindings", false);
  const failed = tryGit(plain.dir, "merge", "--no-edit", "feature");
  assert.notEqual(failed.status, 0, "git alone should report a conflict");
  assert.match(readFileSync(join(plain.dir, plain.file), "utf8"), /^<<<<<<< /m);

  const driven = repositoryFor("import-bindings", true);
  const merged = tryGit(driven.dir, "merge", "--no-edit", "feature");
  assert.equal(merged.status, 0, merged.stdout + merged.stderr);
  assert.equal(readFileSync(join(driven.dir, driven.file), "utf8"), driven.expected);
  assert.equal(git(driven.dir, "status", "--porcelain").trim(), "");
  assert.equal(git(driven.dir, "rev-list", "--count", "--merges", "HEAD").trim(), "1");
});

test("the driver handles TSX, rebases and cherry-picks", { skip }, () => {
  const rebased = repositoryFor("react-components", true);
  git(rebased.dir, "checkout", "--quiet", "feature");
  const rebase = tryGit(rebased.dir, "rebase", "main");
  assert.equal(rebase.status, 0, rebase.stdout + rebase.stderr);
  // During a rebase the roles are swapped: main is "ours", so its additions come first.
  assert.equal(readFileSync(join(rebased.dir, rebased.file), "utf8"), rebased.expected);

  const picked = repositoryFor("add-functions-same-spot", true);
  const pick = tryGit(picked.dir, "cherry-pick", "feature");
  assert.equal(pick.status, 0, pick.stdout + pick.stderr);
  assert.equal(readFileSync(join(picked.dir, picked.file), "utf8"), picked.expected);
});

test("a real conflict stops the merge and leaves markers in the working tree", { skip }, () => {
  const repo = repositoryFor("edit-same-line", true);
  const merged = tryGit(repo.dir, "merge", "--no-edit", "feature");
  assert.notEqual(merged.status, 0);
  assert.equal(readFileSync(join(repo.dir, repo.file), "utf8"), repo.expected);
  assert.match(git(repo.dir, "status", "--porcelain"), /^UU src\.ts$/m);
});

test("files the driver is not registered for are left to git", { skip }, () => {
  const dir = tempDir("tsplice-repo-");
  git(dir, "init", "--quiet");
  install({ cliPath: CLI, cwd: dir });
  writeFileSync(join(dir, "notes.md"), "one\ntwo\nthree\n");
  git(dir, "add", "--all");
  git(dir, "commit", "--quiet", "-m", "base");
  git(dir, "checkout", "--quiet", "-b", "feature");
  writeFileSync(join(dir, "notes.md"), "one\ntwo\nthree\nfour\n");
  git(dir, "commit", "--quiet", "-am", "theirs");
  git(dir, "checkout", "--quiet", "main");
  writeFileSync(join(dir, "notes.md"), "zero\none\ntwo\nthree\n");
  git(dir, "commit", "--quiet", "-am", "ours");
  assert.equal(tryGit(dir, "merge", "--no-edit", "feature").status, 0);
  assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "zero\none\ntwo\nthree\nfour\n");
});
