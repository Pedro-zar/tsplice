# tsplice

A merge driver for git that merges TypeScript and JavaScript files by their structure.

Git merges text line by line. Two branches that each add a function at the end of the same file, or each add a name to the same `import`, edit the same lines, so git stops with a conflict even though the changes have nothing to do with each other. tsplice parses the three versions of the file, pairs up their declarations by name, and merges each declaration on its own. Lines are only compared inside a declaration that both branches edited.

```
base                         ours                              theirs
import { a } from "./m";     import { a, b } from "./m";       import { a, c } from "./m";

                             export function one() {}          export function two() {}
```

`git merge` stops with a conflict here. With tsplice the result is:

```ts
import { a, b, c } from "./m";

export function one() {}

export function two() {}
```

## Status

Version 0.1. The merge works at the top level of a file:

| Situation | Result |
| --- | --- |
| Both sides add different declarations, anywhere, including the same spot | Both kept, ours first |
| Both sides add names to the same `import` | One import with the union of the names |
| One side moves a declaration, the other edits it | Moved and edited |
| One side deletes a declaration, the other adds one next to it | Deleted and added |
| One side edits a doc comment, the other the code under it | Both edits |
| Both sides edit the same declaration | Line merge inside that declaration only |
| One side deletes a declaration the other edited | Conflict, showing the edited version |
| Both sides add a declaration with the same name and different bodies | Conflict |

Supported files: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`.

Not done yet, in rough order of value (see [Roadmap](#roadmap)): merging inside classes, interfaces, enums and object literals; detecting renames; grouping function overloads; two different reorderings of the same file.

## Install

Requires Node 20 or later and git. Developed and tested on Node 22.

```sh
npm install
npm run build
npm test
```

## Use as a git merge driver

From the root of the repository whose merges should go through tsplice:

```sh
node /path/to/tsplice/dist/src/cli.js install
```

This registers the driver in the repository's git config and adds one line per supported extension to `.gitattributes`:

```
*.ts merge=tsplice
```

From then on `git merge`, `git rebase` and `git cherry-pick` call tsplice for those files. Pass `--global` to register the driver for every repository of the current user; `.gitattributes` is then up to each repository.

## Use from the command line

```sh
tsplice merge base.ts ours.ts theirs.ts            # result on stdout
tsplice merge base.ts ours.ts theirs.ts -o out.ts  # result in a file
tsplice merge base.ts ours.ts theirs.ts --json     # plus a decision report on stderr
```

The exit status is 0 for a clean merge, 1 when conflict markers were written, 2 for usage and I/O errors. The report lists what happened to every declaration:

```json
{
  "strategy": "structural",
  "fallbackReason": null,
  "conflicts": 0,
  "decisions": [
    { "key": "import:./m", "action": "merged-import", "conflicts": 0 },
    { "key": "function:one", "action": "added-ours", "conflicts": 0 },
    { "key": "function:two", "action": "added-theirs", "conflicts": 0 }
  ]
}
```

## Use as a library

```ts
import { mergeSource } from "tsplice";

const result = mergeSource({ fileName: "src/app.ts", base, ours, theirs });
result.text;       // merged source, with conflict markers if result.conflicts > 0
result.strategy;   // "structural", "line" or "trivial"
```

## When tsplice steps aside

A structural merge that is wrong is worse than a conflict, so the whole file goes through an ordinary line merge, the same thing git does, whenever the structural view cannot be trusted:

- the file type is not supported;
- any of the three versions has syntax errors;
- several statements share a line (minified code);
- both sides reordered the declarations in incompatible ways;
- both sides rewrote unnamed top-level statements in ways that cannot be paired up;
- the structurally merged file does not parse.

The report's `fallbackReason` says which rule applied.

## How it works

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the member model, the order merge and the fallback rules. In short:

1. Each version is split into members: one per top-level statement, owning its leading comments and blank lines. The split is lossless, so nothing is reformatted.
2. Members get a key from their kind and name (`function:parse`, `import:react`). Unnamed statements get a key from their tokens.
3. Each key is decided three-way: unchanged, taken from one side, deleted, merged, or in conflict.
4. The order comes from the side that moved things, with the other side's additions slotted in after their nearest surviving neighbor.

The TypeScript compiler is used as the parser. The diff, the three-way merge and the structural merge are implemented here.

## Tests

`npm test` builds the project and runs:

- unit tests for the LCS, the line merge, the member model and the import merge;
- golden fixtures in `fixtures/`, each a `base`/`ours`/`theirs` triple with the expected result and a record of whether plain git conflicts on it;
- a model-based test that generates hundreds of files with independent edits on each side and checks the merge against the known answer;
- end-to-end tests that create temporary repositories and run `git merge`, `git rebase` and `git cherry-pick` through the driver.

After changing merge behavior on purpose, run `npm run fixtures:update` and review the diff of `fixtures/`.

## Roadmap

1. **Replay harness.** Re-run every merge commit of real open-source repositories through tsplice and compare with what the maintainers committed. This turns "better than git" into a number.
2. **Nested members.** Apply the same merge inside classes, interfaces, enums, namespaces and exported object literals.
3. **Moves and renames.** Recognize a declaration that was renamed or moved to another position on one side and edited on the other.
4. **Overloads and declaration groups.** Treat a function's overload signatures and implementation as one member.
5. **Formatting-aware comparison.** Ignore changes a formatter made when deciding whether a side really edited a declaration.

## License

MIT. See [LICENSE](LICENSE).
