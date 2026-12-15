# Architecture

```
src/
  cli.ts            command line: merge, driver, install
  index.ts          library entry point
  git/driver.ts     git merge driver contract and installation
  merge/merge.ts    structural three-way merge of one file
  ts/members.ts     splits a source file into keyed members
  ts/imports.ts     three-way merge of one import declaration
  text/diff3.ts     line-based three-way merge and conflict rendering
  text/lcs.ts       longest common subsequence (Myers)
```

Dependencies point downwards: `merge` uses `ts` and `text`; `ts` and `text` know nothing about each other or about git.

## Members

`parseMembers` parses a file with the TypeScript compiler and cuts its text into one chunk per top-level statement.

A chunk starts right after the previous statement's line and ends at the end of the statement's own line. It therefore owns the blank lines and comments above the statement and a comment trailing on the same line:

```ts
const a = 1; // first        <- member 1: body "const a = 1; // first\n"
                             <- member 2: lead "\n/** Doc. */\n"
/** Doc. */
function f() {}              <-           body "function f() {}\n"
// footer                    <- trailer
```

- `lead` is the text before the statement's first token, `body` is the rest.
- Text after the last statement is the file's `trailer`.
- Concatenating every member's text and the trailer gives back the file byte for byte. A test checks this for every fixture.

Because a member carries its own spacing and comments, moving or inserting it does not need a formatter.

### Keys

A member's key is its kind and declared name: `function:parse`, `class:Server`, `import:react`, `variable:a,b`. A repeated key gets a counter (`function:f#2`).

Statements that declare nothing (`app.listen(3000)`) are keyed by a hash of their tokens. Editing one changes its key, which would look like a removal and an addition. `pairEditedStatements` repairs the common case: between two declarations both versions share, the same number of unnamed statements removed and added is read as in-place edits, and the edited statements inherit the original keys.

## Merging one file

`mergeSource` runs these steps:

1. **Trivial cases.** If two of the three versions are identical the answer is known without parsing.
2. **Guards.** Unsupported type, syntax errors, statements sharing a line: line merge.
3. **Pair edited unnamed statements**, then check that at most one side still has unpaired changes to them. Otherwise: line merge.
4. **Decide every key** (`decide`). With the member's text in base, ours and theirs:

   | base | ours | theirs | outcome |
   | --- | --- | --- | --- |
   | x | x | x' | theirs |
   | x | x' | x | ours |
   | x | x' | x' | either |
   | x | x' | x'' | merge the content |
   | x | x | gone | deleted |
   | x | x' | gone | conflict (edit against delete) |
   | - | y | - | added |
   | - | y | y' | merge the content with an empty base |

   Content is merged in two parts. The `lead` is merged as text, and a difference in blank lines alone is never a conflict. The `body` is merged structurally if it is an import, and line by line otherwise.
5. **Order.** If theirs kept the relative order of the base's members, ours is the skeleton; if only ours kept it, theirs is; if both moved things the same way, ours is. Two incompatible reorderings fall back to a line merge. Members the skeleton lacks are inserted after their nearest preceding neighbor that survived, and after anything the skeleton side added at the same spot, so two additions at one position come out as ours then theirs.
6. **Assemble** the surviving members in order, then the merged trailer.
7. **Verify.** A result without conflicts must parse. If it does not, line merge.

## Imports

`mergeImportMembers` reads the three versions of an import into a small model (default name, namespace name, named bindings, attributes) and merges each part:

- named bindings are merged as a set: additions from both sides are kept, a removal by one side wins;
- the default name, namespace name and attributes are merged as single values, and two different changes are a conflict;
- the declaration is printed again in the style of ours (quotes, semicolon, brace spacing, one line or one binding per line), and the list stays sorted if it was sorted.

It returns `null`, handing the declaration to the line merge, when the parts cannot be merged or when the declaration contains comments that printing would drop.

## Line merge

`diff3` is the classic algorithm: align base with ours and base with theirs by LCS, walk the base, and split it into stable runs and unstable regions. An unstable region changed by one side takes that side; changed identically takes either; changed differently becomes a conflict, after trimming the lines both sides agree on at its edges.

`lcsPairs` is Myers' O(ND) algorithm over interned integers with common prefix and suffix trimming. Past an edit distance of 6000 it gives up on the middle section and reports only the shared prefix and suffix, which keeps memory bounded for files with nothing in common.

## Git

Git runs the driver as `tsplice driver %O %A %B %L %P`: ancestor, ours, theirs (temporary files), the conflict marker size, and the path in the repository. The temporary files have no extension, so `%P` decides how the file is parsed. The driver writes the result over `%A` and exits with 1 if it left conflict markers.
