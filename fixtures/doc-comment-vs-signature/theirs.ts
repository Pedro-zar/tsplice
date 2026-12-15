/**
 * Formats a price.
 */
export function formatPrice(value: number, currency = "USD"): string {
  return `${value.toFixed(2)} ${currency}`;
}
