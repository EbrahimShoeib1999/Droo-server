import { addMonths, buildSchedule, type Frequency } from "./installments.js";
import { formatMoney, sumMinor } from "./money.js";

function total(rows: { amountMinor: number }[]): number {
  return sumMinor(rows.map((row) => row.amountMinor));
}

/**
 * The API reports problems per field, so the assertion reads the field message
 * out of the HttpException response instead of its generic "Validation failed".
 */
function expectFieldError(run: () => unknown, field: string, pattern: RegExp): void {
  try {
    run();
  } catch (error: any) {
    const body = error?.getResponse?.() ?? {};
    const messages: string[] = body.errors?.[field] ?? [];
    expect(messages.join(" | ")).toMatch(pattern);
    return;
  }
  throw new Error(`expected a field error on ${field}`);
}

describe("buildSchedule", () => {
  const start = new Date("2027-01-15T00:00:00.000Z");

  it("adds up to the contract total exactly when it does not divide evenly", () => {
    // 1,000,000.01 over 3 rows: 333,333.34 + 333,333.34 + 333,333.33
    const rows = buildSchedule({
      totalMinor: 100000001,
      downPaymentMinor: 0,
      frequency: "monthly",
      installmentsCount: 3,
      startDate: start,
    });
    expect(rows.map((row) => formatMoney(row.amountMinor))).toEqual([
      "333333.34",
      "333333.34",
      "333333.33",
    ]);
    expect(total(rows)).toBe(100000001);
  });

  it("spreads a single halala over the first row", () => {
    const rows = buildSchedule({
      totalMinor: 100001,
      downPaymentMinor: 0,
      frequency: "monthly",
      installmentsCount: 3,
      startDate: start,
    });
    expect(rows.map((row) => formatMoney(row.amountMinor))).toEqual(["333.34", "333.34", "333.33"]);
    expect(total(rows)).toBe(100001);
  });

  it("puts the down payment first, due on the start date, and the rest after it", () => {
    const rows = buildSchedule({
      totalMinor: 50000000,
      downPaymentMinor: 10000000,
      frequency: "quarterly",
      installmentsCount: 4,
      startDate: start,
    });
    expect(rows).toHaveLength(5);
    expect(formatMoney(rows[0].amountMinor)).toBe("100000.00");
    expect(rows[0].dueDate.toISOString()).toBe(start.toISOString());
    expect(rows[1].dueDate.toISOString()).toBe(addMonths(start, 3).toISOString());
    expect(rows[4].dueDate.toISOString()).toBe(addMonths(start, 12).toISOString());
    expect(total(rows)).toBe(50000000);
  });

  it("keeps the invariant over many uneven totals", () => {
    // Deterministic pseudo-random sweep: 300 schedules, every one must close.
    let seed = 20261218;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    const frequencies: Frequency[] = ["monthly", "quarterly", "semi_annual", "annual"];
    for (let i = 0; i < 300; i++) {
      const count = (next() % 12) + 1;
      const totalMinor = (next() % 900000000) + count; // always at least 1 minor unit per row
      const downPaymentMinor = next() % 2 === 0 ? 0 : next() % Math.max(1, totalMinor);
      const rows = buildSchedule({
        totalMinor,
        downPaymentMinor,
        frequency: frequencies[next() % frequencies.length],
        installmentsCount: count,
        startDate: start,
      });
      expect(total(rows)).toBe(totalMinor);
      expect(rows.every((row) => row.amountMinor > 0)).toBe(true);
    }
  });

  it("clamps a month-end start date instead of skipping into the next month", () => {
    const rows = buildSchedule({
      totalMinor: 30000,
      downPaymentMinor: 0,
      frequency: "monthly",
      installmentsCount: 3,
      startDate: new Date("2027-01-31T00:00:00.000Z"),
    });
    expect(rows.map((row) => row.dueDate.toISOString().slice(0, 10))).toEqual([
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });

  it("accepts a custom plan that adds up and keeps the given dates", () => {
    const rows = buildSchedule({
      totalMinor: 100000,
      downPaymentMinor: 0,
      frequency: "custom",
      startDate: start,
      customRows: [
        { dueDate: "2027-02-01", amount: "400.00" },
        { dueDate: "2027-05-01", amount: "600.00" },
      ],
    });
    expect(rows.map((row) => formatMoney(row.amountMinor))).toEqual(["400.00", "600.00"]);
    expect(total(rows)).toBe(100000);
  });

  it("refuses a custom plan that does not add up to the contract", () => {
    expectFieldError(
      () =>
        buildSchedule({
          totalMinor: 100000,
          downPaymentMinor: 0,
          frequency: "custom",
          startDate: start,
          customRows: [
            { dueDate: "2027-02-01", amount: "400.00" },
            { dueDate: "2027-05-01", amount: "599.99" },
          ],
        }),
      "plan.installments",
      /the rows total 999\.99 but the contract is 1000\.00/,
    );
  });

  it("refuses a custom plan with rows out of order", () => {
    expectFieldError(
      () =>
        buildSchedule({
        totalMinor: 100000,
        downPaymentMinor: 0,
        frequency: "custom",
        startDate: start,
        customRows: [
          { dueDate: "2027-05-01", amount: "500.00" },
          { dueDate: "2027-02-01", amount: "500.00" },
        ],
      }),
      "plan.installments[1].dueDate",
      /ascending order/,
    );
  });

  it("refuses a count that would need a zero row", () => {
    expectFieldError(
      () =>
        buildSchedule({
          totalMinor: 2,
          downPaymentMinor: 0,
          frequency: "monthly",
          installmentsCount: 3,
          startDate: start,
        }),
      "plan.installmentsCount",
      /cannot split 0\.02 without a zero row/,
    );
  });

  it("refuses a down payment larger than the contract", () => {
    expectFieldError(
      () =>
        buildSchedule({
          totalMinor: 1000,
          downPaymentMinor: 1001,
          frequency: "monthly",
          installmentsCount: 1,
          startDate: start,
        }),
      "downPayment",
      /cannot exceed the contract total/,
    );
  });

  it("refuses a missing installment count on a periodic plan", () => {
    expectFieldError(
      () =>
        buildSchedule({
          totalMinor: 1000,
          downPaymentMinor: 0,
          frequency: "monthly",
          startDate: start,
        }),
      "plan.installmentsCount",
      /number of installments is required/,
    );
  });
});
