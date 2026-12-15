export function current(): number {
  return Date.now();
}

export function legacyTimestamp(): string {
  return new Date().toISOString();
}
