import { ConflictException } from "@nestjs/common";
import { Dec, Decimal, money, moneyString, sumDecimals } from "./money.js";

/**
 * Owner statement maths, kept pure so it can be tested without a database and so the numbers
 * on a statement have exactly one definition.
 *
 * A statement is built from movements, never from figures the client sends:
 *   rent collected  → `RemPayment` posted against a lease on a unit the owner holds a share of
 *   expenses        → `RemExpense` approved inside the period, on an owned unit or on a property
 *                     the owner holds units in
 *   management fee  → the owner's active `RemManagementAgreement`, applied to the revenue it
 *                     covers (unit scope > property scope > whole portfolio, each unit billed once)
 *
 * Rounding rule: each line is rounded to 2 decimals once, with HALF_UP. The statement totals are
 * then the sums of those rounded lines — so `sum(lines) == total` exactly, in Decimal, with no
 * remainder to hide anywhere. `netPayout = gross - expenses - fees` follows from the same sums.
 */

export type StatementLineType = "rent_collected" | "expense" | "management_fee";

export interface StatementLine {
  type: StatementLineType;
  date: string;
  label: string;
  refId: string;
  propertyId: string | null;
  unitId: string | null;
  unitCode: string | null;
  sharePercent: string | null;
  amount: string;
}

export interface ShareInput {
  unitId: string;
  unitCode: string;
  propertyId: string | null;
  sharePercent: Dec;
}

export interface PaymentInput {
  id: string;
  leaseId: string;
  unitId: string;
  unitCode: string;
  propertyId: string | null;
  amount: Dec;
  paidAt: Date;
  tenantName?: string | null;
}

export interface ExpenseInput {
  id: string;
  /** null on an expense raised without a property (a unit-only expense still carries its unit) */
  propertyId: string | null;
  unitId: string | null;
  amount: Dec;
  expenseDate: Date;
  description: string;
}

export interface AgreementInput {
  id: string;
  scope: string; // property | unit
  unitId: string | null;
  propertyId: string | null;
  feePercent: Dec;
  feeFixed: Dec;
  currency: string;
}

export interface StatementInput {
  shares: ShareInput[];
  payments: PaymentInput[];
  expenses: ExpenseInput[];
  agreements: AgreementInput[];
  /** propertyId → number of active units in it, for allocating property-level expenses */
  unitCounts: Record<string, number>;
}

export interface StatementTotals {
  grossCollected: Dec;
  expenses: Dec;
  managementFees: Dec;
  netPayout: Dec;
  lines: StatementLine[];
}

const SCOPE_RANK: Record<string, number> = { unit: 0, property: 1, portfolio: 2 };

function scopeOf(agreement: AgreementInput): "unit" | "property" | "portfolio" {
  if (agreement.scope === "unit" && agreement.unitId) return "unit";
  if (agreement.scope === "property" && agreement.propertyId) return "property";
  return "portfolio";
}

/**
 * Builds the lines and the four totals. Zero-amount lines are dropped: an owner statement with
 * a 0.00 rent line on a unit that collected nothing in the period is noise, and dropping it
 * cannot change a total because a zero line adds nothing.
 */
export function buildStatement(input: StatementInput): StatementTotals {
  const shareByUnit = new Map<string, ShareInput>();
  for (const share of input.shares) shareByUnit.set(share.unitId, share);

  const propertyByUnit = new Map<string, string | null>();
  for (const share of input.shares) propertyByUnit.set(share.unitId, share.propertyId);

  const ownedUnitsByProperty = new Map<string, number>();
  for (const share of input.shares) {
    if (!share.propertyId) continue;
    ownedUnitsByProperty.set(share.propertyId, (ownedUnitsByProperty.get(share.propertyId) ?? 0) + 1);
  }

  const lines: StatementLine[] = [];

  // ---- rent collected, allocated by the owner's share of the unit ----
  for (const payment of input.payments) {
    const share = shareByUnit.get(payment.unitId);
    if (!share) continue;
    const amount = money(payment.amount.mul(share.sharePercent).div(100));
    if (!amount.greaterThan(0)) continue;
    lines.push({
      type: "rent_collected",
      date: payment.paidAt.toISOString(),
      label: payment.tenantName
        ? `Rent collected — ${payment.unitCode} (${payment.tenantName})`
        : `Rent collected — ${payment.unitCode}`,
      refId: payment.id,
      propertyId: payment.propertyId,
      unitId: payment.unitId,
      unitCode: payment.unitCode,
      sharePercent: moneyString(share.sharePercent),
      amount: moneyString(amount),
    });
  }

  // ---- expenses: unit-level by share, property-level by owned-unit count ----
  for (const expense of input.expenses) {
    let amount: Dec | null = null;
    let shareLabel: string | null = null;
    if (expense.unitId) {
      const share = shareByUnit.get(expense.unitId);
      if (!share) continue;
      amount = money(expense.amount.mul(share.sharePercent).div(100));
      shareLabel = moneyString(share.sharePercent);
    } else {
      if (!expense.propertyId) continue;
      const owned = ownedUnitsByProperty.get(expense.propertyId) ?? 0;
      const total = input.unitCounts[expense.propertyId] ?? 0;
      if (owned === 0 || total === 0) continue;
      amount = money(expense.amount.mul(owned).div(total));
      shareLabel = `${owned}/${total}`;
    }
    if (!amount.greaterThan(0)) continue;
    lines.push({
      type: "expense",
      date: expense.expenseDate.toISOString(),
      label: `Expense — ${expense.description}`,
      refId: expense.id,
      propertyId: expense.propertyId,
      unitId: expense.unitId,
      unitCode: expense.unitId ? (shareByUnit.get(expense.unitId)?.unitCode ?? null) : null,
      sharePercent: shareLabel,
      amount: moneyString(amount),
    });
  }

  // ---- management fees: each unit's revenue is billed by the most specific agreement once ----
  const revenueByUnit = new Map<string, Dec>();
  for (const line of lines) {
    if (line.type !== "rent_collected" || !line.unitId) continue;
    const current = revenueByUnit.get(line.unitId) ?? new Decimal(0);
    revenueByUnit.set(line.unitId, current.plus(new Decimal(line.amount)));
  }

  const remainingRevenue = new Map(revenueByUnit);
  const ordered = [...input.agreements].sort(
    (a, b) => SCOPE_RANK[scopeOf(a)] - SCOPE_RANK[scopeOf(b)],
  );
  for (const agreement of ordered) {
    const scope = scopeOf(agreement);
    let base = new Decimal(0);

    if (scope === "unit") {
      const revenue = remainingRevenue.get(agreement.unitId as string);
      if (revenue) {
        base = revenue;
        remainingRevenue.delete(agreement.unitId as string);
      }
    } else if (scope === "property") {
      for (const [unitId, revenue] of [...remainingRevenue.entries()]) {
        if (propertyByUnit.get(unitId) !== agreement.propertyId) continue;
        base = base.plus(revenue);
        remainingRevenue.delete(unitId);
      }
    } else {
      for (const revenue of remainingRevenue.values()) base = base.plus(revenue);
      remainingRevenue.clear();
    }

    const fee = money(base.mul(agreement.feePercent).div(100)).plus(money(agreement.feeFixed));
    if (!fee.greaterThan(0)) continue;
    lines.push({
      type: "management_fee",
      date: new Date().toISOString(),
      label:
        scope === "unit"
          ? `Management fee — ${agreement.feePercent.toFixed(2)}% of unit revenue`
          : scope === "property"
            ? `Management fee — ${agreement.feePercent.toFixed(2)}% of property revenue`
            : `Management fee — ${agreement.feePercent.toFixed(2)}% of portfolio revenue`,
      refId: agreement.id,
      propertyId: agreement.propertyId ?? null,
      unitId: agreement.unitId ?? null,
      unitCode: null,
      sharePercent: moneyString(agreement.feePercent),
      amount: moneyString(fee),
    });
  }

  return totalsOf(lines);
}

/** Totals derived from the lines themselves — the only definition of a statement's numbers. */
export function totalsOf(lines: readonly StatementLine[]): StatementTotals {
  const pick = (type: StatementLineType) =>
    sumDecimals(
      lines.filter((line) => line.type === type).map((line) => new Decimal(line.amount)),
    );
  const grossCollected = pick("rent_collected");
  const expenses = pick("expense");
  const managementFees = pick("management_fee");
  return {
    grossCollected,
    expenses,
    managementFees,
    netPayout: grossCollected.minus(expenses).minus(managementFees),
    lines: [...lines],
  };
}

export interface StoredStatementTotals {
  grossCollected: Dec | string;
  expenses: Dec | string;
  managementFees: Dec | string;
  netPayout: Dec | string;
}

/**
 * Guards a statement that came out of the database: its stored totals must equal the sum of its
 * stored lines, and `netPayout` must equal `gross - expenses - fees`. A statement that fails this
 * is not served as if it were right — the caller gets a 409 naming the statement, because a
 * wrong payout figure is worse than an error.
 */
export function assertStatementBalanced(
  code: string,
  stored: StoredStatementTotals,
  lines: readonly StatementLine[],
): void {
  const computed = totalsOf(lines);
  const pairs: Array<[string, Dec, Dec]> = [
    ["grossCollected", new Decimal(stored.grossCollected), computed.grossCollected],
    ["expenses", new Decimal(stored.expenses), computed.expenses],
    ["managementFees", new Decimal(stored.managementFees), computed.managementFees],
    ["netPayout", new Decimal(stored.netPayout), computed.netPayout],
  ];
  const broken = pairs.filter(([, storedValue, computedValue]) => !storedValue.equals(computedValue));
  if (broken.length === 0) return;
  throw new ConflictException({
    message: `Owner statement ${code} does not balance against its lines`,
    errors: {
      _form: broken.map(
        ([field, storedValue, computedValue]) =>
          `${field}: stored ${storedValue.toFixed(2)} but its lines sum to ${computedValue.toFixed(2)}`,
      ),
    },
  });
}
