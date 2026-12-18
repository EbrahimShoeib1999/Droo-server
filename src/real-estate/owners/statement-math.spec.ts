import { ConflictException } from "@nestjs/common";
import { Decimal } from "./money.js";
import {
  AgreementInput,
  assertStatementBalanced,
  buildStatement,
  ExpenseInput,
  PaymentInput,
  ShareInput,
  totalsOf,
} from "./statement-math.js";

const d = (value: string | number) => new Decimal(value);

function share(unitId: string, percent: string | number, propertyId = "prop-1"): ShareInput {
  return { unitId, unitCode: `U-${unitId}`, propertyId, sharePercent: d(percent) };
}

function payment(id: string, unitId: string, amount: string | number, day = 10, propertyId = "prop-1"): PaymentInput {
  return {
    id,
    leaseId: `lease-${unitId}`,
    unitId,
    unitCode: `U-${unitId}`,
    propertyId,
    amount: d(amount),
    paidAt: new Date(Date.UTC(2026, 0, day)),
    tenantName: "Tenant",
  };
}

function expense(id: string, propertyId: string, amount: string | number, unitId: string | null = null): ExpenseInput {
  return {
    id,
    propertyId,
    unitId,
    amount: d(amount),
    expenseDate: new Date(Date.UTC(2026, 0, 15)),
    description: "Repair",
  };
}

function agreement(overrides: Partial<AgreementInput>): AgreementInput {
  return {
    id: "agr-1",
    scope: "property",
    unitId: null,
    propertyId: null,
    feePercent: d(0),
    feeFixed: d(0),
    currency: "SAR",
    ...overrides,
  };
}

describe("buildStatement", () => {
  it("allocates collected rent by the owner's share of each unit", () => {
    const result = buildStatement({
      shares: [share("u1", "50")],
      payments: [payment("p1", "u1", "1000.00")],
      expenses: [],
      agreements: [],
      unitCounts: { "prop-1": 2 },
    });

    expect(result.grossCollected.toFixed(2)).toBe("500.00");
    expect(result.netPayout.toFixed(2)).toBe("500.00");
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].type).toBe("rent_collected");
    expect(result.lines[0].amount).toBe("500.00");
    expect(result.lines[0].sharePercent).toBe("50.00");
  });

  it("rounds each line HALF_UP and keeps the totals equal to the sum of the lines", () => {
    // 100.01 × 33.33% = 33.333333 -> 33.33 per line, three lines = 99.99, not 99.9999
    const result = buildStatement({
      shares: [share("u1", "33.33")],
      payments: [
        payment("p1", "u1", "100.01", 5),
        payment("p2", "u1", "100.01", 6),
        payment("p3", "u1", "100.01", 7),
      ],
      expenses: [],
      agreements: [],
      unitCounts: {},
    });

    expect(result.lines.map((line) => line.amount)).toEqual(["33.33", "33.33", "33.33"]);
    expect(result.grossCollected.toFixed(2)).toBe("99.99");
    expect(totalsOf(result.lines).grossCollected.equals(result.grossCollected)).toBe(true);
  });

  it("rounds a half cent away from zero", () => {
    // 10.01 × 50% = 5.005 -> 5.01
    const result = buildStatement({
      shares: [share("u1", "50")],
      payments: [payment("p1", "u1", "10.01")],
      expenses: [],
      agreements: [],
      unitCounts: {},
    });
    expect(result.lines[0].amount).toBe("5.01");
  });

  it("ignores payments on units the owner holds no share of", () => {
    const result = buildStatement({
      shares: [share("u1", "100")],
      payments: [payment("p1", "u2", "1000.00")],
      expenses: [],
      agreements: [],
      unitCounts: {},
    });
    expect(result.lines).toHaveLength(0);
    expect(result.netPayout.toFixed(2)).toBe("0.00");
  });

  it("allocates a unit expense by the owner's share", () => {
    const result = buildStatement({
      shares: [share("u1", "25")],
      payments: [],
      expenses: [expense("e1", "prop-1", "400.00", "u1")],
      agreements: [],
      unitCounts: { "prop-1": 4 },
    });
    expect(result.expenses.toFixed(2)).toBe("100.00");
    expect(result.netPayout.toFixed(2)).toBe("-100.00");
    expect(result.lines[0].sharePercent).toBe("25.00");
  });

  it("allocates a property expense by the number of units the owner holds", () => {
    const result = buildStatement({
      shares: [share("u1", "100"), share("u2", "100")],
      payments: [],
      expenses: [expense("e1", "prop-1", "1000.00")],
      agreements: [],
      unitCounts: { "prop-1": 8 },
    });
    // 2 of 8 units -> 250.00
    expect(result.expenses.toFixed(2)).toBe("250.00");
    expect(result.lines[0].sharePercent).toBe("2/8");
  });

  it("skips a property expense when the property has no units recorded", () => {
    const result = buildStatement({
      shares: [share("u1", "100")],
      payments: [],
      expenses: [expense("e1", "prop-1", "1000.00")],
      agreements: [],
      unitCounts: {},
    });
    expect(result.expenses.toFixed(2)).toBe("0.00");
    expect(result.lines).toHaveLength(0);
  });

  it("applies a unit-scoped management fee to that unit's revenue only", () => {
    const result = buildStatement({
      shares: [share("u1", "100"), share("u2", "100")],
      payments: [payment("p1", "u1", "1000.00"), payment("p2", "u2", "500.00")],
      expenses: [],
      agreements: [agreement({ scope: "unit", unitId: "u1", feePercent: d(10) })],
      unitCounts: {},
    });
    expect(result.grossCollected.toFixed(2)).toBe("1500.00");
    expect(result.managementFees.toFixed(2)).toBe("100.00");
    expect(result.netPayout.toFixed(2)).toBe("1400.00");
  });

  it("bills a property fee on the revenue of that property and leaves other properties alone", () => {
    const result = buildStatement({
      shares: [share("u1", "100", "prop-1"), share("u2", "100", "prop-2")],
      payments: [payment("p1", "u1", "1000.00"), payment("p2", "u2", "500.00")],
      expenses: [],
      agreements: [agreement({ scope: "property", propertyId: "prop-1", feePercent: d(5) })],
      unitCounts: {},
    });
    expect(result.managementFees.toFixed(2)).toBe("50.00");
  });

  it("bills each unit's revenue once when a unit, a property and a portfolio fee all exist", () => {
    const result = buildStatement({
      shares: [share("u1", "100", "prop-1"), share("u2", "100", "prop-1")],
      payments: [payment("p1", "u1", "1000.00"), payment("p2", "u2", "2000.00")],
      expenses: [],
      agreements: [
        agreement({ id: "portfolio", scope: "property", propertyId: null, unitId: null, feePercent: d(1) }),
        agreement({ id: "unit", scope: "unit", unitId: "u1", feePercent: d(10) }),
        agreement({ id: "property", scope: "property", propertyId: "prop-1", feePercent: d(5) }),
      ],
      unitCounts: {},
    });

    const fees = result.lines.filter((line) => line.type === "management_fee");
    // unit fee on 1000 = 100.00; property fee on the remaining 2000 = 100.00; portfolio sees 0
    expect(fees.map((line) => [line.refId, line.amount])).toEqual([
      ["unit", "100.00"],
      ["property", "100.00"],
    ]);
    expect(result.managementFees.toFixed(2)).toBe("200.00");
    expect(result.netPayout.toFixed(2)).toBe("2800.00");
  });

  it("adds a fixed fee once, on top of the percentage", () => {
    const result = buildStatement({
      shares: [share("u1", "100")],
      payments: [payment("p1", "u1", "1000.00")],
      expenses: [],
      agreements: [agreement({ feePercent: d(5), feeFixed: d(250) })],
      unitCounts: {},
    });
    expect(result.managementFees.toFixed(2)).toBe("300.00");
  });

  it("keeps netPayout exactly equal to gross minus expenses minus fees", () => {
    const result = buildStatement({
      shares: [share("u1", "33.33"), share("u2", "66.67")],
      payments: [payment("p1", "u1", "1234.57"), payment("p2", "u2", "987.65")],
      expenses: [expense("e1", "prop-1", "321.99", "u1"), expense("e2", "prop-1", "77.77")],
      agreements: [agreement({ scope: "property", propertyId: "prop-1", feePercent: d(7.5), feeFixed: d(10) })],
      unitCounts: { "prop-1": 3 },
    });

    const expected = result.grossCollected.minus(result.expenses).minus(result.managementFees);
    expect(result.netPayout.equals(expected)).toBe(true);
    expect(totalsOf(result.lines).netPayout.equals(result.netPayout)).toBe(true);
  });

  it("drops zero-amount lines instead of writing 0.00 rows", () => {
    const result = buildStatement({
      shares: [share("u1", "100")],
      payments: [payment("p1", "u1", "0.01")],
      expenses: [],
      agreements: [],
      unitCounts: {},
    });
    // 0.01 × 100% = 0.01, kept; a share of 0% would drop
    expect(result.lines).toHaveLength(1);

    const zeroShare = buildStatement({
      shares: [share("u1", "0")],
      payments: [payment("p1", "u1", "1000.00")],
      expenses: [],
      agreements: [],
      unitCounts: {},
    });
    expect(zeroShare.lines).toHaveLength(0);
  });
});

describe("assertStatementBalanced", () => {
  const lines = buildStatement({
    shares: [share("u1", "50")],
    payments: [payment("p1", "u1", "1000.00")],
    expenses: [expense("e1", "prop-1", "100.00", "u1")],
    agreements: [agreement({ feePercent: d(10) })],
    unitCounts: { "prop-1": 1 },
  }).lines;

  it("accepts a statement whose totals are the sums of its lines", () => {
    expect(() =>
      assertStatementBalanced(
        "OWS-0001",
        {
          grossCollected: "500.00",
          expenses: "50.00",
          managementFees: "50.00",
          netPayout: "400.00",
        },
        lines,
      ),
    ).not.toThrow();
  });

  it("refuses a statement whose netPayout was rounded somewhere else", () => {
    expect(() =>
      assertStatementBalanced(
        "OWS-0001",
        {
          grossCollected: "500.00",
          expenses: "50.00",
          managementFees: "50.00",
          netPayout: "400.01",
        },
        lines,
      ),
    ).toThrow(ConflictException);
  });

  it("names the field that does not match", () => {
    try {
      assertStatementBalanced(
        "OWS-0002",
        { grossCollected: "499.99", expenses: "50.00", managementFees: "50.00", netPayout: "399.99" },
        lines,
      );
      fail("expected a ConflictException");
    } catch (error) {
      const response = (error as ConflictException).getResponse() as {
        errors: Record<string, string[]>;
      };
      expect(response.errors._form.join(" ")).toContain("grossCollected: stored 499.99");
    }
  });
});
