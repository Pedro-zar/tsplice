/**
 * Integration with git's custom merge driver mechanism.
 *
 * Git calls the driver once per conflicting path with three temporary files:
 * the common ancestor (%O), the current version (%A) and the other branch's
 * version (%B). The driver writes the result over %A and exits with 0 when the
 * merge is clean, or a non-zero status when it left conflict markers.
 *
 * See "Defining a custom merge driver" in gitattributes(5).
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeSource, type MergeResult } from "../merge/merge.js";
import { SUPPORTED_EXTENSIONS } from "../ts/members.js";

export const DRIVER_NAME = "tsplice";

export interface DriverArgs {
  basePath: string;
  oursPath: string;
  theirsPath: string;
  /** Conflict marker size (%L). */
  markerSize?: number;
  /** Path of the file in the repository (%P); decides how it is parsed. */
  pathName: string;
}

export function runDriver(args: DriverArgs): MergeResult {
  const result = mergeSource(
    {
      fileName: args.pathName,
      base: readFileSync(args.basePath, "utf8"),
      ours: readFileSync(args.oursPath, "utf8"),
      theirs: readFileSync(args.theirsPath, "utf8"),
    },
    { markerSize: args.markerSize },
  );
  writeFileSync(args.oursPath, result.text);
  return result;
}

export interface InstallOptions {
  /** Absolute path of the compiled cli.js that git should run. */
  cliPath: string;
  /** Register the driver in the user's global git config instead of the repository's. */
  global?: boolean;
  /** Repository root; .gitattributes is written here. Defaults to the current directory. */
  cwd?: string;
}

export interface InstallReport {
  driverCommand: string;
  attributesFile: string | null;
  addedPatterns: string[];
}

/** Registers the merge driver and routes supported file types to it. */
export function install(options: InstallOptions): InstallReport {
  const cwd = options.cwd ?? process.cwd();
  const scope = options.global ? ["--global"] : [];
  const driverCommand = `node "${options.cliPath}" driver %O %A %B %L %P`;
  const git = (...args: string[]): void => {
    execFileSync("git", ["config", ...scope, ...args], { cwd, stdio: "pipe" });
  };
  git(`merge.${DRIVER_NAME}.name`, "tsplice structural merge for TypeScript and JavaScript");
  git(`merge.${DRIVER_NAME}.driver`, driverCommand);

  // Attributes are per repository; a global install leaves them to the user.
  if (options.global) return { driverCommand, attributesFile: null, addedPatterns: [] };

  const attributesFile = join(cwd, ".gitattributes");
  const existing = existsSync(attributesFile) ? readFileSync(attributesFile, "utf8") : "";
  const present = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
  const addedPatterns: string[] = [];
  for (const extension of SUPPORTED_EXTENSIONS) {
    const line = `*${extension} merge=${DRIVER_NAME}`;
    if (!present.has(line)) addedPatterns.push(line);
  }
  if (addedPatterns.length > 0) {
    const separator = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
    writeFileSync(attributesFile, existing + separator + addedPatterns.join("\n") + "\n");
  }
  return { driverCommand, attributesFile, addedPatterns };
}
