// Cart totals for the checkout page.

/** Sum of price × quantity over the items, before tax. */
export function subtotal(items) {
  return items.reduce((sum, it) => sum + it.price * it.qty, 0);
}

/** Subtotal plus tax, rounded to cents. `taxRate` is a fraction: 0.08 for 8%. */
export function total(items, taxRate) {
  const sum = subtotal(items);
  return Math.round(sum * taxRate * 100) / 100;
}

/** A percentage discount code, applied to the total; unknown codes change nothing. */
export function applyCode(amount, code) {
  const codes = { SAVE10: 0.1, SAVE25: 0.25 };
  const off = codes[code] ?? 0;
  return Math.round(amount * (1 - off) * 100) / 100;
}
