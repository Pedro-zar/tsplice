export const VERSION = "1.0.0";

export function isDebug(): boolean {
  return process.env.DEBUG === "1";
}
