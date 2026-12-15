export const RETRIES = 3;

export function delay(attempt: number): number {
  return attempt * 250;
}

export function label(attempt: number): string {
  return `attempt ${attempt}`;
}

export function isLast(attempt: number): boolean {
  return attempt === RETRIES;
}
