export const RETRIES = 3;

export function delay(attempt: number): number {
  return attempt * 100;
}

export function label(attempt: number): string {
  return `attempt ${attempt}`;
}
