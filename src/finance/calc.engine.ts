/**
 * Central financial calculation engine (WP-FIN-03).
 *
 * All monetary values are integer MINOR UNITS (e.g. halalas/cents). Using
 * integer arithmetic with an explicit half-up rounding mode gives exact,
 * deterministic results for currency and avoids binary floating-point drift.
 * This is the single source of truth for invoice/item math; callers must not
 * recompute totals independently.
 */

export interface CalcItemInput {
  quantity: number;
  unitPrice: number; // minor units
  taxRate?: number; // percentage, e.g. 15 = 15%
  discount?: number; // fixed amount, minor units
}

export interface CalcItemResult {
  lineSubtotal: number; // quantity * unitPrice
  lineTax: number; // round(lineSubtotal * taxRate / 100)
  lineDiscount: number; // clamped to [0, lineSubtotal]
  lineTotal: number; // lineSubtotal - lineDiscount + lineTax
}

export interface CalcInvoiceResult {
  subTotal: number; // sum(lineSubtotal)
  totalTax: number; // sum(lineTax)
  totalDiscount: number; // sum(lineDiscount)
  grandTotal: number; // subTotal + totalTax - totalDiscount
  items: CalcItemResult[];
}

/** Round half up to the nearest integer (toward +Infinity on .5). */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

function clampNonNegative(value: number): number {
  return value < 0 ? 0 : value;
}

export function calcItem(item: CalcItemInput): CalcItemResult {
  const quantity = Math.trunc(item.quantity);
  const unitPrice = Math.trunc(item.unitPrice);
  if (quantity < 0 || unitPrice < 0) {
    throw new Error("quantity and unitPrice must be non-negative");
  }
  const taxRate = item.taxRate ?? 0;
  if (taxRate < 0) {
    throw new Error("taxRate must be non-negative");
  }

  const lineSubtotal = quantity * unitPrice;
  const lineTax = roundHalfUp((lineSubtotal * taxRate) / 100);
  // Discount cannot exceed the line subtotal.
  const lineDiscount = clampNonNegative(Math.trunc(item.discount ?? 0));
  const effectiveDiscount = Math.min(lineDiscount, lineSubtotal);
  const lineTotal = lineSubtotal - effectiveDiscount + lineTax;

  return {
    lineSubtotal,
    lineTax,
    lineDiscount: effectiveDiscount,
    lineTotal,
  };
}

export function calcInvoice(items: CalcItemInput[]): CalcInvoiceResult {
  const results = items.map(calcItem);
  const subTotal = results.reduce((s, r) => s + r.lineSubtotal, 0);
  const totalTax = results.reduce((s, r) => s + r.lineTax, 0);
  const totalDiscount = results.reduce((s, r) => s + r.lineDiscount, 0);
  const grandTotal = subTotal + totalTax - totalDiscount;
  return { subTotal, totalTax, totalDiscount, grandTotal, items: results };
}