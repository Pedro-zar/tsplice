function formatItem(item: string): string {
  return `- ${item}`;
}

export function render(items: string[]): string {
  return items.map(formatItem).join("\n");
}

export function count(items: string[]): number {
  return items.length;
}
