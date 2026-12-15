/**
 * Structural three-way merge of a single import declaration.
 *
 * Two branches that each add a name to `import { a } from "x"` touch the same
 * line, which a line merge reports as a conflict. Treated as a set of
 * bindings, the two edits are independent and the union is the answer.
 */

import ts from "typescript";
import type { Member } from "./members.js";

interface NamedBinding {
  /** Name as exported by the module (may be a quoted string in recent syntax). */
  imported: string;
  /** Name bound in this file. */
  local: string;
  typeOnly: boolean;
}

interface ImportModel {
  typeOnly: boolean;
  defaultName: string | null;
  namespaceName: string | null;
  /** null when the declaration has no `{ ... }` clause. */
  named: NamedBinding[] | null;
  /** Module specifier exactly as written, quotes included. */
  rawModule: string;
  attributes: string | null;
}

interface PrintStyle {
  semicolon: boolean;
  multiline: boolean;
  indent: string;
  trailingComma: boolean;
  braceSpacing: boolean;
  eol: string;
}

const EMPTY_MODEL = { defaultName: null, namespaceName: null, named: null, attributes: null } as const;

function readImport(member: Member): ImportModel | null {
  const node = member.node;
  if (!ts.isImportDeclaration(node)) return null;
  const sourceFile = node.getSourceFile();
  const clause = node.importClause;

  let namespaceName: string | null = null;
  let named: NamedBinding[] | null = null;
  const bindings = clause?.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) {
    namespaceName = bindings.name.text;
  } else if (bindings && ts.isNamedImports(bindings)) {
    named = bindings.elements.map((element) => ({
      imported: (element.propertyName ?? element.name).getText(sourceFile),
      local: element.name.text,
      typeOnly: element.isTypeOnly,
    }));
  }

  const withAttributes = node as ts.ImportDeclaration & { attributes?: ts.Node; assertClause?: ts.Node };
  const attributes = withAttributes.attributes ?? withAttributes.assertClause;

  return {
    typeOnly: clause?.isTypeOnly === true,
    defaultName: clause?.name?.text ?? null,
    namespaceName,
    named,
    rawModule: node.moduleSpecifier.getText(sourceFile),
    attributes: attributes ? attributes.getText(sourceFile) : null,
  };
}

function statementText(member: Member): string {
  return member.text.slice(member.nodeStart, member.nodeEnd);
}

/** Comments inside the declaration would be lost when it is printed again. */
function hasInnerComments(member: Member, model: ImportModel): boolean {
  const text = statementText(member).replace(model.rawModule, "");
  return text.includes("//") || text.includes("/*");
}

function bindingKey(binding: NamedBinding): string {
  return `${binding.typeOnly ? "type " : ""}${binding.imported} as ${binding.local}`;
}

const UNRESOLVED = Symbol("unresolved");

/** Three-way merge of one scalar value. */
function scalar<T>(base: T, ours: T, theirs: T): T | typeof UNRESOLVED {
  if (ours === theirs) return ours;
  if (ours === base) return theirs;
  if (theirs === base) return ours;
  return UNRESOLVED;
}

function isSorted(bindings: readonly NamedBinding[]): boolean {
  for (let i = 1; i < bindings.length; i++) {
    if (compareBindings(bindings[i - 1]!, bindings[i]!) > 0) return false;
  }
  return true;
}

function compareBindings(a: NamedBinding, b: NamedBinding): number {
  const left = a.imported.toLowerCase();
  const right = b.imported.toLowerCase();
  if (left !== right) return left < right ? -1 : 1;
  return a.imported < b.imported ? -1 : a.imported > b.imported ? 1 : 0;
}

function mergeNamed(
  base: NamedBinding[] | null,
  ours: NamedBinding[] | null,
  theirs: NamedBinding[] | null,
): NamedBinding[] | null {
  if (ours === null && theirs === null) return null;
  const inBase = new Set((base ?? []).map(bindingKey));
  const inOurs = new Set((ours ?? []).map(bindingKey));
  const inTheirs = new Set((theirs ?? []).map(bindingKey));

  const result: NamedBinding[] = [];
  for (const binding of ours ?? []) {
    const key = bindingKey(binding);
    // Kept unless theirs removed a binding that was in the base.
    if (inTheirs.has(key) || !inBase.has(key)) result.push(binding);
  }
  for (const binding of theirs ?? []) {
    const key = bindingKey(binding);
    if (!inOurs.has(key) && !inBase.has(key)) result.push(binding);
  }

  const keepSorted = ours && ours.length > 1 ? isSorted(ours) : theirs !== null && theirs.length > 1 && isSorted(theirs);
  if (keepSorted) result.sort(compareBindings);
  return result;
}

function detectStyle(member: Member): PrintStyle {
  const text = statementText(member);
  const eol = member.text.includes("\r\n") ? "\r\n" : "\n";
  const style: PrintStyle = {
    semicolon: text.trimEnd().endsWith(";"),
    multiline: false,
    indent: "  ",
    trailingComma: false,
    braceSpacing: true,
    eol,
  };
  const open = text.indexOf("{");
  const close = text.indexOf("}", open + 1);
  if (open < 0 || close < 0) return style;

  const inner = text.slice(open + 1, close);
  style.multiline = inner.includes("\n");
  style.trailingComma = /,\s*$/.test(inner);
  if (style.multiline) {
    const indent = /\n([ \t]*)\S/.exec(inner);
    if (indent) style.indent = indent[1]!;
  } else if (inner.trim().length > 0) {
    style.braceSpacing = inner.startsWith(" ");
  }
  return style;
}

function printBinding(binding: NamedBinding): string {
  const prefix = binding.typeOnly ? "type " : "";
  return binding.imported === binding.local
    ? `${prefix}${binding.imported}`
    : `${prefix}${binding.imported} as ${binding.local}`;
}

function printImport(model: ImportModel, style: PrintStyle): string {
  const parts: string[] = [];
  if (model.defaultName) parts.push(model.defaultName);
  if (model.namespaceName) parts.push(`* as ${model.namespaceName}`);
  if (model.named && model.named.length > 0) {
    const names = model.named.map(printBinding);
    if (style.multiline) {
      const lines = names.map((name) => style.indent + name);
      parts.push(`{${style.eol}${lines.join("," + style.eol)}${style.trailingComma ? "," : ""}${style.eol}}`);
    } else {
      const pad = style.braceSpacing ? " " : "";
      parts.push(`{${pad}${names.join(", ")}${pad}}`);
    }
  }

  let out = "import ";
  if (parts.length > 0) {
    out += `${model.typeOnly ? "type " : ""}${parts.join(", ")} from `;
  }
  out += model.rawModule;
  if (model.attributes) out += ` ${model.attributes}`;
  if (style.semicolon) out += ";";
  return out;
}

/**
 * Merges three versions of the same import declaration. `base` is null when
 * both sides added the import independently.
 *
 * Returns the merged member body (see `Member.body`), or null when the
 * bindings cannot be merged structurally and the caller should fall back to a
 * line merge.
 */
export function mergeImportMembers(base: Member | null, ours: Member, theirs: Member): string | null {
  const o = readImport(ours);
  const t = readImport(theirs);
  const b = base ? readImport(base) : null;
  if (!o || !t || (base && !b)) return null;
  if (hasInnerComments(ours, o) || hasInnerComments(theirs, t)) return null;
  if (o.typeOnly !== t.typeOnly) return null;

  const origin = b ?? EMPTY_MODEL;
  const defaultName = scalar(origin.defaultName, o.defaultName, t.defaultName);
  const namespaceName = scalar(origin.namespaceName, o.namespaceName, t.namespaceName);
  const attributes = scalar(origin.attributes, o.attributes, t.attributes);
  if (defaultName === UNRESOLVED || namespaceName === UNRESOLVED || attributes === UNRESOLVED) return null;

  const named = mergeNamed(origin.named, o.named, t.named);
  // `import * as ns, { a } from "x"` is not valid syntax.
  if (namespaceName !== null && named !== null && named.length > 0) return null;

  const merged: ImportModel = {
    typeOnly: o.typeOnly,
    defaultName,
    namespaceName,
    named,
    rawModule: o.rawModule,
    attributes,
  };
  // Formatting follows ours, unless only theirs has a `{ ... }` clause to copy from.
  const style = o.named === null && t.named !== null ? { ...detectStyle(theirs), semicolon: detectStyle(ours).semicolon } : detectStyle(ours);
  return printImport(merged, style) + ours.text.slice(ours.nodeEnd);
}
