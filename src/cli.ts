#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { install, runDriver } from "./git/driver.js";
import { mergeSource, type MergeResult } from "./merge/merge.js";

const USAGE = `tsplice - structural three-way merge for TypeScript and JavaScript

Usage:
  tsplice merge <base> <ours> <theirs> [options]
      Merge three versions of a file and print the result.
        -o, --output <file>   write the result to <file> instead of stdout
        --path <name>         file name used to pick the parser (default: <ours>)
        --diff3               include the base version in conflict blocks
        --marker-size <n>     length of conflict markers (default: 7)
        --json                print a report of what was decided, as JSON, on stderr

  tsplice driver %O %A %B %L %P
      Run as a git merge driver. Writes the result over %A.

  tsplice install [--global]
      Register the driver in git config and add it to .gitattributes.

  tsplice --help | --version

Exit status: 0 when the merge is clean, 1 when conflicts remain, 2 on errors.
`;

class UsageError extends Error {}

function report(result: MergeResult): string {
  return JSON.stringify(
    {
      strategy: result.strategy,
      fallbackReason: result.fallbackReason ?? null,
      conflicts: result.conflicts,
      decisions: result.decisions,
    },
    null,
    2,
  );
}

function runMerge(args: string[]): number {
  const positional: string[] = [];
  let output: string | null = null;
  let pathName: string | null = null;
  let style: "merge" | "diff3" = "merge";
  let markerSize: number | undefined;
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const value = (): string => {
      const next = args[++i];
      if (next === undefined) throw new UsageError(`${arg} needs a value`);
      return next;
    };
    if (arg === "-o" || arg === "--output") output = value();
    else if (arg === "--path") pathName = value();
    else if (arg === "--diff3") style = "diff3";
    else if (arg === "--json") json = true;
    else if (arg === "--marker-size") {
      markerSize = Number.parseInt(value(), 10);
      if (!Number.isInteger(markerSize) || markerSize < 1) throw new UsageError("--marker-size needs a positive integer");
    } else if (arg.startsWith("-")) throw new UsageError(`unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 3) throw new UsageError("merge needs exactly three files: <base> <ours> <theirs>");
  const [basePath, oursPath, theirsPath] = positional as [string, string, string];

  const result = mergeSource(
    {
      fileName: pathName ?? oursPath,
      base: readFileSync(basePath, "utf8"),
      ours: readFileSync(oursPath, "utf8"),
      theirs: readFileSync(theirsPath, "utf8"),
    },
    { style, markerSize },
  );
  if (output) writeFileSync(output, result.text);
  else process.stdout.write(result.text);
  if (json) process.stderr.write(report(result) + "\n");
  return result.conflicts > 0 ? 1 : 0;
}

function runDriverCommand(args: string[]): number {
  if (args.length < 5) throw new UsageError("driver needs five arguments: %O %A %B %L %P");
  const [basePath, oursPath, theirsPath, markerSize, pathName] = args as [string, string, string, string, string];
  const size = Number.parseInt(markerSize, 10);
  const result = runDriver({
    basePath,
    oursPath,
    theirsPath,
    markerSize: Number.isInteger(size) && size > 0 ? size : undefined,
    pathName,
  });
  return result.conflicts > 0 ? 1 : 0;
}

function runInstall(args: string[]): number {
  const unknown = args.find((arg) => arg !== "--global");
  if (unknown) throw new UsageError(`unknown option ${unknown}`);
  const outcome = install({ cliPath: fileURLToPath(import.meta.url), global: args.includes("--global") });
  process.stdout.write(`merge.tsplice.driver = ${outcome.driverCommand}\n`);
  if (outcome.attributesFile === null) {
    process.stdout.write("Add lines such as `*.ts merge=tsplice` to .gitattributes in each repository.\n");
  } else if (outcome.addedPatterns.length > 0) {
    process.stdout.write(`Added ${outcome.addedPatterns.length} patterns to ${outcome.attributesFile}\n`);
  } else {
    process.stdout.write(`${outcome.attributesFile} already routes supported files to tsplice\n`);
  }
  return 0;
}

function version(): string {
  const manifest = new URL("../../package.json", import.meta.url);
  return (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "merge":
        return runMerge(rest);
      case "driver":
        return runDriverCommand(rest);
      case "install":
        return runInstall(rest);
      case "--version":
      case "-v":
        process.stdout.write(version() + "\n");
        return 0;
      case undefined:
      case "--help":
      case "-h":
        process.stdout.write(USAGE);
        return command === undefined ? 2 : 0;
      default:
        throw new UsageError(`unknown command ${command}`);
    }
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`tsplice: ${error.message}\n\n${USAGE}`);
    } else {
      process.stderr.write(`tsplice: ${error instanceof Error ? error.message : String(error)}\n`);
    }
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
