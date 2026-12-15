export const VERSION = "1.0.0";

export function isDebug(): boolean {
<<<<<<< ours
  return process.env.DEBUG === "1";
=======
  return process.argv.includes("--debug");
>>>>>>> theirs
}
