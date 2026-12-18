import { calcInvoice, calcItem } from "./calc.engine.js";

/**
 * The four discount shapes a real invoice takes. Tax is charged on what the
 * customer pays, so every expected number here is (amount - discount) * rate.
 */
describe("invoice calculation", () => {
  it("charges tax on the amount after a partial line discount", () => {
    const item = calcItem({ quantity: 1, unitPrice: 1000, taxRate: 15, discount: 200 });
    expect(item.lineSubtotal).toBe(1000);
    expect(item.lineTax).toBe(120);
    expect(item.lineTotal).toBe(920);

    const invoice = calcInvoice([{ quantity: 1, unitPrice: 1000, taxRate: 15, discount: 200 }]);
    expect(invoice).toMatchObject({ subTotal: 1000, totalTax: 120, totalDiscount: 200, grandTotal: 920 });
  });

  it("charges no tax when a line is fully discounted", () => {
    const item = calcItem({ quantity: 1, unitPrice: 1000, taxRate: 15, discount: 1000 });
    expect(item.lineTax).toBe(0);
    expect(item.lineTotal).toBe(0);
  });

  it("applies an invoice-level discount before tax", () => {
    const invoice = calcInvoice([{ quantity: 1, unitPrice: 1000, taxRate: 15 }], 100);
    expect(invoice.subTotal).toBe(1000);
    expect(invoice.totalDiscount).toBe(100);
    expect(invoice.totalTax).toBe(135);
    expect(invoice.grandTotal).toBe(1035);
  });

  it("allocates an invoice discount across two lines, one of them discounted", () => {
    const invoice = calcInvoice(
      [
        { quantity: 1, unitPrice: 1000, taxRate: 15, discount: 200 },
        { quantity: 1, unitPrice: 500, taxRate: 15 },
      ],
      150,
    );
    expect(invoice.subTotal).toBe(1500);
    expect(invoice.totalDiscount).toBe(350);
    // tax is rounded per line: 708 * 15% = 106.2 -> 106, 442 * 15% = 66.3 -> 66
    expect(invoice.totalTax).toBe(172);
    expect(invoice.grandTotal).toBe(1322);
    const lineSum = invoice.items.reduce((s, row) => s + row.lineTotal, 0);
    expect(lineSum).toBe(invoice.grandTotal);
  });

  it("does not lose the allocated discount when the last line has zero net", () => {
    const invoice = calcInvoice([
      { quantity: 1, unitPrice: 1, taxRate: 15 },
      { quantity: 1, unitPrice: 1, taxRate: 15 },
      { quantity: 1, unitPrice: 100, discount: 100, taxRate: 15 },
    ], 1);
    expect(invoice.invoiceDiscount).toBe(1);
    expect(invoice.items.map((line) => line.lineTotal)).toEqual([1, 0, 0]);
    expect(invoice.grandTotal).toBe(1);
  });

  it("never discounts more than the invoice is worth", () => {
    const invoice = calcInvoice([{ quantity: 1, unitPrice: 1000, taxRate: 15 }], 5000);
    expect(invoice.totalDiscount).toBe(1000);
    expect(invoice.totalTax).toBe(0);
    expect(invoice.grandTotal).toBe(0);
  });
});
