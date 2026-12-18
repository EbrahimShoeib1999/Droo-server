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
  totalDiscount: number; // sum(lineDiscount) + invoiceDiscount
  invoiceDiscount: number; // applied discount across the whole invoice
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
  // Discount cannot exceed the line subtotal.
  const lineDiscount = clampNonNegative(Math.trunc(item.discount ?? 0));
  const effectiveDiscount = Math.min(lineDiscount, lineSubtotal);
  // Tax is charged on what the customer actually pays for the line, so the
  // discount comes off before the rate is applied. Charging tax on the
  // pre-discount amount overstates the tax and the total.
  const taxableBase = lineSubtotal - effectiveDiscount;
  const lineTax = roundHalfUp((taxableBase * taxRate) / 100);
  const lineTotal = taxableBase + lineTax;

  return {
    lineSubtotal,
    lineTax,
    lineDiscount: effectiveDiscount,
    lineTotal,
  };
}

/**
 * Totals for an invoice.
 *
 * `invoiceDiscount` is a discount on the invoice as a whole, on top of any
 * per-line discount. It is allocated across the lines in proportion to what is
 * left of each line after its own discount, so tax on every line is charged on
 * the amount the customer pays for that line, and the line totals always add
 * up to the invoice total.
 */
export function calcInvoice(items: CalcItemInput[], invoiceDiscount = 0): CalcInvoiceResult {
  const results = items.map(calcItem);
  const subTotal = results.reduce((s, r) => s + r.lineSubtotal, 0);
  const lineDiscountTotal = results.reduce((s, r) => s + r.lineDiscount, 0);
  const netAfterLines = subTotal - lineDiscountTotal;
  const discount = Math.min(clampNonNegative(Math.trunc(invoiceDiscount)), netAfterLines);

  if (discount === 0) {
    const totalTax = results.reduce((s, r) => s + r.lineTax, 0);
    return {
      subTotal,
      totalTax,
      totalDiscount: lineDiscountTotal,
      invoiceDiscount: 0,
      grandTotal: netAfterLines + totalTax,
      items: results,
    };
  }

  // Cumulative proportional shares keep every partial allocation bounded by
  // the line's remaining subtotal. A zero-value last line loses no discount.
  let prefix = 0n;
  let allocated = 0n;
  const shares = results.map((row) => {
    prefix += BigInt(row.lineSubtotal - row.lineDiscount);
    const throughThisLine = (BigInt(discount) * prefix) / BigInt(netAfterLines);
    const share = throughThisLine - allocated;
    allocated = throughThisLine;
    return Number(share);
  });

  let totalTax = 0;
  const adjusted = results.map((row, index) => {
    const base = row.lineSubtotal - row.lineDiscount - shares[index];
    const taxRate = items[index].taxRate ?? 0;
    const lineTax = roundHalfUp((base * taxRate) / 100);
    totalTax += lineTax;
    return { ...row, lineTax, lineTotal: base + lineTax };
  });

  return {
    subTotal,
    totalTax,
    totalDiscount: lineDiscountTotal + discount,
    invoiceDiscount: discount,
    grandTotal: netAfterLines - discount + totalTax,
    items: adjusted,
  };
}