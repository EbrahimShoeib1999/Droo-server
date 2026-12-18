import { BadRequestException } from "@nestjs/common";
import { Decimal } from "../owners/money.js";
import { computeReading } from "./consumption.js";

const d = (value: string | number) => new Decimal(value);

describe("computeReading", () => {
  it("subtracts the previous reading and multiplies by the tariff", () => {
    const result = computeReading({ reading: d("1234.567"), previousReading: d("1100.000"), unitPrice: d("0.1800") });
    expect(result.consumption.toFixed(3)).toBe("134.567");
    // 134.567 × 0.18 = 24.22206 -> 24.22
    expect(result.amount.toFixed(2)).toBe("24.22");
  });

  it("treats a first reading as measured from zero", () => {
    const result = computeReading({ reading: d("10.500"), previousReading: null, unitPrice: d("1.0000") });
    expect(result.previousReading.toFixed(3)).toBe("0.000");
    expect(result.consumption.toFixed(3)).toBe("10.500");
    expect(result.amount.toFixed(2)).toBe("10.50");
  });

  it("rounds a half cent up, not to even", () => {
    const result = computeReading({ reading: d("1.000"), previousReading: d("0.000"), unitPrice: d("0.0050") });
    expect(result.amount.toFixed(2)).toBe("0.01");
  });

  it("allows a zero-consumption reading and charges nothing", () => {
    const result = computeReading({ reading: d("500.000"), previousReading: d("500.000"), unitPrice: d("0.1800") });
    expect(result.consumption.toFixed(3)).toBe("0.000");
    expect(result.amount.toFixed(2)).toBe("0.00");
  });

  it("refuses a reading below the previous one and names the field", () => {
    try {
      computeReading({ reading: d("100.000"), previousReading: d("150.000"), unitPrice: d("0.1800") });
      fail("expected a BadRequestException");
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      const response = (error as BadRequestException).getResponse() as {
        errors: Record<string, string[]>;
      };
      expect(Object.keys(response.errors)).toEqual(["reading"]);
      expect(response.errors.reading[0]).toContain("150.000");
    }
  });

  it("keeps three decimals of consumption for the stored reading", () => {
    const result = computeReading({ reading: d("100.001"), previousReading: d("99.999"), unitPrice: d("2.5000") });
    expect(result.consumption.toFixed(3)).toBe("0.002");
    // 0.002 × 2.5 = 0.005 -> 0.01
    expect(result.amount.toFixed(2)).toBe("0.01");
  });
});
