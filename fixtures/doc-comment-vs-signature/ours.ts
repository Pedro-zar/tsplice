/**
 * Formats a price for display, with two decimal places.
 */
export function formatPrice(value: number): string {
  return value.toFixed(2);
}
