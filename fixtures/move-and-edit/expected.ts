function formatItem(item: string): string {
  const trimmed = item.trim();
  return `- ${trimmed}`;
}

export function render(items: string[]): string {
  return items.map(formatItem).join("\n");
}

export function count(items: string[]): number {
  return items.length;
}
