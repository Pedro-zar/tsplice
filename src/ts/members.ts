/**
 * Splits a TypeScript/JavaScript source file into "members": its top-level
 * statements, each with a stable identity key and the exact text it owns.
 *
 * The split is lossless. Concatenating every member's text and the trailer
 * gives back the original file byte for byte, so the merge can reorder and
 * recombine members without reformatting anything.
 */

import { createHash } from "node:crypto";
import ts from "typescript";

export type MemberKind =
  | "import"
  | "import-equals"
  | "function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "namespace"
  | "variable"
  | "export"
  | "export-default"
  | "export-equals"
  | "statement";

export interface Member {
  /** Identity used to pair this member with its counterparts in the other versions. */
  key: string;
  kind: MemberKind;
  /** Declared name, or null for statements that declare nothing. */
  name: string | null;
  /**
   * Text owned by the member: leading blank lines and comments, the statement,
   * a trailing same-line comment and the line break.
   */
  text: string;
  /** Part of `text` before the statement: blank lines and leading comments. */
  lead: string;
  /** Part of `text` from the statement's first token to the end of its line. */
  body: string;
  /** Offsets of the statement itself inside `text`. */
  nodeStart: number;
  nodeEnd: number;
  node: ts.Statement;
}

export interface ParsedFile {
  fileName: string;
  text: string;
  sourceFile: ts.SourceFile;
  members: Member[];
  /** Text after the last statement: closing comments and blank lines. */
  trailer: string;
  syntaxErrors: number;
  /** True when a statement shares its line with the next one (minified code). */
  sharedLines: boolean;
}

const SCRIPT_KINDS: Record<string, ts.ScriptKind> = {
  ".ts": ts.ScriptKind.TS,
  ".mts": ts.ScriptKind.TS,
  ".cts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".mjs": ts.ScriptKind.JS,
  ".cjs": ts.ScriptKind.JS,
  ".jsx": ts.ScriptKind.JSX,
};

export const SUPPORTED_EXTENSIONS: readonly string[] = Object.keys(SCRIPT_KINDS);

function scriptKindFor(fileName: string): ts.ScriptKind | undefined {
  const lower = fileName.toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot < 0 ? undefined : SCRIPT_KINDS[lower.slice(dot)];
}

export function isSupportedFile(fileName: string): boolean {
  return scriptKindFor(fileName) !== undefined;
}

export function parseMembers(fileName: string, text: string): ParsedFile {
  const scriptKind = scriptKindFor(fileName);
  if (scriptKind === undefined) throw new Error(`Unsupported file type: ${fileName}`);

  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind);
  const members: Member[] = [];
  const seen = new Map<string, number>();
  let sharedLines = false;
  let pos = 0;

  const statements = sourceFile.statements;
  statements.forEach((statement, index) => {
    const end = chunkEnd(text, statement.getEnd());
    const chunk = text.slice(pos, end);
    if (index < statements.length - 1 && !chunk.endsWith("\n")) sharedLines = true;

    const { kind, name } = describe(statement, sourceFile);
    const baseKey = `${kind}:${name ?? fingerprint(statement, sourceFile)}`;
    const count = (seen.get(baseKey) ?? 0) + 1;
    seen.set(baseKey, count);

    const nodeStart = statement.getStart(sourceFile) - pos;
    members.push({
      key: count === 1 ? baseKey : `${baseKey}#${count}`,
      kind,
      name,
      text: chunk,
      lead: chunk.slice(0, nodeStart),
      body: chunk.slice(nodeStart),
      nodeStart,
      nodeEnd: statement.getEnd() - pos,
      node: statement,
    });
    pos = end;
  });

  const diagnostics = (sourceFile as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics;
  return {
    fileName,
    text,
    sourceFile,
    members,
    trailer: text.slice(pos),
    syntaxErrors: diagnostics?.length ?? 0,
    sharedLines,
  };
}

/**
 * End of the text a statement owns: past a comment trailing on the same line
 * and past the line break. A statement followed by another one on the same
 * line owns nothing beyond its last token.
 */
function chunkEnd(text: string, statementEnd: number): number {
  let pos = statementEnd;
  const trailing = ts.getTrailingCommentRanges(text, statementEnd);
  if (trailing && trailing.length > 0) pos = trailing[trailing.length - 1]!.end;
  while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos++;
  if (pos >= text.length) return text.length;
  if (text[pos] === "\r" && text[pos + 1] === "\n") return pos + 2;
  if (text[pos] === "\n") return pos + 1;
  return statementEnd;
}

/** Hash of a statement's tokens, so spacing and line breaks do not change it. */
function fingerprint(statement: ts.Statement, sourceFile: ts.SourceFile): string {
  const tokens: string[] = [];
  const visit = (node: ts.Node): void => {
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
      const text = node.getText(sourceFile);
      if (text.length > 0) tokens.push(text);
      return;
    }
    children.forEach(visit);
  };
  visit(statement);
  return createHash("sha1").update(tokens.join(" ")).digest("hex").slice(0, 12);
}

function describe(statement: ts.Statement, sourceFile: ts.SourceFile): { kind: MemberKind; name: string | null } {
  if (ts.isImportDeclaration(statement)) {
    const specifier = ts.isStringLiteralLike(statement.moduleSpecifier)
      ? statement.moduleSpecifier.text
      : statement.moduleSpecifier.getText(sourceFile);
    const typeOnly = statement.importClause?.isTypeOnly === true;
    return { kind: "import", name: typeOnly ? `${specifier} (type)` : specifier };
  }
  if (ts.isImportEqualsDeclaration(statement)) {
    return { kind: "import-equals", name: statement.name.text };
  }
  if (ts.isFunctionDeclaration(statement)) {
    return { kind: "function", name: statement.name?.text ?? "default" };
  }
  if (ts.isClassDeclaration(statement)) {
    return { kind: "class", name: statement.name?.text ?? "default" };
  }
  if (ts.isInterfaceDeclaration(statement)) return { kind: "interface", name: statement.name.text };
  if (ts.isTypeAliasDeclaration(statement)) return { kind: "type", name: statement.name.text };
  if (ts.isEnumDeclaration(statement)) return { kind: "enum", name: statement.name.text };
  if (ts.isModuleDeclaration(statement)) return { kind: "namespace", name: statement.name.text };
  if (ts.isVariableStatement(statement)) {
    const names: string[] = [];
    for (const declaration of statement.declarationList.declarations) {
      collectBindingNames(declaration.name, names);
    }
    return { kind: "variable", name: names.length > 0 ? names.join(",") : null };
  }
  if (ts.isExportAssignment(statement)) {
    return { kind: statement.isExportEquals ? "export-equals" : "export-default", name: "default" };
  }
  if (ts.isExportDeclaration(statement)) {
    if (statement.moduleSpecifier && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      return { kind: "export", name: `from ${statement.moduleSpecifier.text}` };
    }
    if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      const names = statement.exportClause.elements.map((element) => element.name.text);
      return { kind: "export", name: names.length > 0 ? names.join(",") : null };
    }
    return { kind: "export", name: null };
  }
  return { kind: "statement", name: null };
}

function collectBindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text);
    return;
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) collectBindingNames(element.name, out);
  }
}

/** True for members whose key comes from their text, not from a declared name. */
export function isAnonymous(member: Member): boolean {
  return member.name === null;
}
