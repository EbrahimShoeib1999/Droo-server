import { BadRequestException } from "@nestjs/common";
import { Dec, Decimal, money } from "../owners/money.js";

/**
 * Meter consumption, kept pure so the arithmetic has one definition.
 *
 * Readings are stored at scale 3 (`Decimal(14,3)`) because a cubic metre or a kWh is read to
 * three decimals; the unit price is scale 4 (`Decimal(10,4)`) because tariffs carry fractions of
 * a halala; the amount charged is scale 2, rounded once with HALF_UP. A reading below the
 * previous one is not "negative consumption" — it is a mis-typed digit or a replaced meter, and
 * it is refused with the field name so the reader can fix the number instead of the report.
 */
export interface ReadingInput {
  reading: Dec;
  previousReading: Dec | null;
  unitPrice: Dec;
}

export interface ReadingResult {
  previousReading: Dec;
  consumption: Dec;
  amount: Dec;
}

export function computeReading(input: ReadingInput): ReadingResult {
  const previous = input.previousReading ?? new Decimal(0);
  const consumption = input.reading.minus(previous);
  if (consumption.lessThan(0)) {
    throw new BadRequestException({
      message: `reading ${input.reading.toFixed(3)} is below the previous reading ${previous.toFixed(3)}`,
      errors: { reading: [`reading cannot be below the previous reading ${previous.toFixed(3)}`] },
    });
  }
  return {
    previousReading: previous,
    consumption,
    amount: money(consumption.mul(input.unitPrice)),
  };
}

/** The consumption for a billable reading: what a service charge should ask for. */
export function billableAmount(result: ReadingResult): Dec {
  return money(result.amount);
}
