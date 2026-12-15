export { mergeSource } from "./merge/merge.js";
export type { Action, Decision, MergeInput, MergeOptions, MergeResult, Strategy } from "./merge/merge.js";
export { diff3, mergeText, splitLines } from "./text/diff3.js";
export type { Chunk, MarkerOptions, TextMergeResult } from "./text/diff3.js";
export { isSupportedFile, parseMembers, SUPPORTED_EXTENSIONS } from "./ts/members.js";
export type { Member, MemberKind, ParsedFile } from "./ts/members.js";
