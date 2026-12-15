export const VERSION = "1.0.0";

export function isDebug(): boolean {
  return process.argv.includes("--debug");
}
