import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Repository root, resolved from the compiled test file in dist/test. */
export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const FIXTURES = join(ROOT, "fixtures");
export const CLI = join(ROOT, "dist", "src", "cli.js");

export interface FixtureMeta {
  description: string;
  strategy?: string;
  fallbackReason?: string | null;
  conflicts?: number;
  /** Whether git's built-in line merge reports conflicts for the same inputs. */
  gitConflicts?: boolean;
}

export interface Fixture {
  name: string;
  dir: string;
  /** File name used for parsing, e.g. "ours.tsx". */
  fileName: string;
  base: string;
  ours: string;
  theirs: string;
  expectedPath: string;
  metaPath: string;
  meta: FixtureMeta;
}

export function loadFixtures(): Fixture[] {
  return readdirSync(FIXTURES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = join(FIXTURES, entry.name);
      const baseFile = readdirSync(dir).find((file) => file.startsWith("base."));
      if (!baseFile) throw new Error(`fixture ${entry.name} has no base file`);
      const extension = baseFile.slice("base".length);
      const metaPath = join(dir, "meta.json");
      return {
        name: entry.name,
        dir,
        fileName: `ours${extension}`,
        base: readFileSync(join(dir, baseFile), "utf8"),
        ours: readFileSync(join(dir, `ours${extension}`), "utf8"),
        theirs: readFileSync(join(dir, `theirs${extension}`), "utf8"),
        expectedPath: join(dir, `expected${extension}`),
        metaPath,
        meta: JSON.parse(readFileSync(metaPath, "utf8")) as FixtureMeta,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function tempDir(prefix = "tsplice-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function hasGit(): boolean {
  return spawnSync("git", ["--version"], { stdio: "ignore" }).status === 0;
}

// Settings that would otherwise come from the machine's own git config. Line
// ending conversion is switched off because Git for Windows enables it by
// default, and the tests compare working tree files byte for byte.
const GIT_SETTINGS = [
  "-c", "user.name=tsplice tests",
  "-c", "user.email=tests@tsplice.invalid",
  "-c", "commit.gpgsign=false",
  "-c", "init.defaultBranch=main",
  "-c", "core.autocrlf=false",
];

/** Runs git in `cwd` with fixed settings; returns stdout. Throws on failure. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", [...GIT_SETTINGS, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** Like `git`, for commands that are allowed to fail. */
export function tryGit(cwd: string, ...args: string[]): { status: number; stdout: string; stderr: string } {
  const result = spawnSync("git", [...GIT_SETTINGS, ...args], { cwd, encoding: "utf8" });
  return { status: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

/** Number of conflicts git's own three-way line merge reports for these inputs. */
export function gitMergeFileConflicts(base: string, ours: string, theirs: string): number {
  const dir = tempDir();
  writeFileSync(join(dir, "base"), base);
  writeFileSync(join(dir, "ours"), ours);
  writeFileSync(join(dir, "theirs"), theirs);
  const result = spawnSync("git", ["merge-file", "-p", "ours", "base", "theirs"], { cwd: dir, encoding: "utf8" });
  if (result.status === null || result.status > 127) throw new Error(`git merge-file failed: ${result.stderr}`);
  return result.status;
}
