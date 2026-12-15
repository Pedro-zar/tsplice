export const RETRIES = 5;

export function delay(attempt: number): number {
  return 2 ** attempt * 100;
}

export function label(attempt: number): string {
  return `attempt ${attempt}`;
}
