/**
 * Formats a price for display, with two decimal places.
 */
export function formatPrice(value: number, currency = "USD"): string {
  return `${value.toFixed(2)} ${currency}`;
}
