export const RETRIES = 5;

export function delay(attempt: number): number {
<<<<<<< ours
  return attempt * 250;
=======
  return 2 ** attempt * 100;
>>>>>>> theirs
}

export function label(attempt: number): string {
  return `attempt ${attempt}`;
}

export function isLast(attempt: number): boolean {
  return attempt === RETRIES;
}
