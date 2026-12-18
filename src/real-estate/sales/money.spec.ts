import { formatMoney, moneyOf, parseMoney, sumMinor } from "./money.js";

describe("money", () => {
  it("parses decimal strings into exact minor units", () => {
    expect(parseMoney("1250.50", "amount")).toBe(125050);
    expect(parseMoney("1250.5", "amount")).toBe(125050);
    expect(parseMoney("1250", "amount")).toBe(125000);
    expect(parseMoney("0.01", "amount")).toBe(1);
    expect(parseMoney("-12.34", "amount")).toBe(-1234);
    expect(parseMoney(1250.5, "amount")).toBe(125050);
  });

  it("formats minor units back to two decimals", () => {
    expect(formatMoney(125050)).toBe("1250.50");
    expect(formatMoney(1)).toBe("0.01");
    expect(formatMoney(0)).toBe("0.00");
    expect(formatMoney(-1234)).toBe("-12.34");
  });

  it("round-trips without drifting", () => {
    for (const value of ["0.01", "0.10", "1.00", "999999999999.99", "123456.78"]) {
      expect(formatMoney(parseMoney(value, "amount"))).toBe(value);
    }
  });

  it("refuses more precision than the column holds", () => {
    expect(() => parseMoney("10.005", "amount")).toThrow();
    expect(() => parseMoney("ten", "amount")).toThrow();
    expect(() => parseMoney("", "amount")).toThrow();
  });

  it("treats an absent optional amount as zero", () => {
    expect(parseMoney(undefined, "downPayment", { required: false })).toBe(0);
    expect(parseMoney(null, "downPayment", { required: false })).toBe(0);
  });

  it("normalises a Decimal column value for the response", () => {
    expect(moneyOf("1250.5")).toBe("1250.50");
    expect(moneyOf(null)).toBe("0.00");
  });

  it("sums minor units without floating point error", () => {
    // 0.1 + 0.2 in cents is exact; in floats it is 0.30000000000000004.
    expect(formatMoney(sumMinor([10, 20]))).toBe("0.30");
    expect(sumMinor([])).toBe(0);
  });
});
