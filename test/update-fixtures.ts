/**
 * Regenerates expected outputs and metadata for every fixture.
 * Run with `npm run fixtures:update`, then review the diff before committing.
 */
import { writeFileSync } from "node:fs";
import { mergeSource } from "../src/index.js";
import { gitMergeFileConflicts, hasGit, loadFixtures } from "./support.js";

const git = hasGit();
for (const fixture of loadFixtures()) {
  const result = mergeSource(fixture);
  writeFileSync(fixture.expectedPath, result.text);
  const meta = {
    description: fixture.meta.description,
    strategy: result.strategy,
    fallbackReason: result.fallbackReason ?? null,
    conflicts: result.conflicts,
    gitConflicts: git
      ? gitMergeFileConflicts(fixture.base, fixture.ours, fixture.theirs) > 0
      : fixture.meta.gitConflicts,
  };
  writeFileSync(fixture.metaPath, JSON.stringify(meta, null, 2) + "\n");
  console.log(`${fixture.name}: ${result.strategy}, ${result.conflicts} conflict(s)`);
}
