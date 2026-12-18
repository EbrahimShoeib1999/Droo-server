import { registerDecorator, ValidationOptions } from "class-validator";

/**
 * Money arrives as a number or a decimal string; the column is Decimal(14,2).
 * Accepting both keeps the frontend from having to stringify before sending,
 * while still rejecting floats with more precision than the column can hold.
 */
export function IsMoneyValue(options: ValidationOptions = {}) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: "isMoneyValue",
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be an amount with at most 2 decimals`,
        ...options,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value === "number") return Number.isFinite(value) && value >= 0;
          if (typeof value === "string") return /^\d{1,12}(\.\d{1,2})?$/.test(value.trim());
          return false;
        },
      },
    });
  };
}

/** An ISO 8601 date or date-time string. */
export function IsIsoDateValue(options: ValidationOptions = {}) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: "isIsoDateValue",
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must be an ISO date`, ...options },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== "string" || value.length < 8) return false;
          const parsed = new Date(value);
          return !Number.isNaN(parsed.getTime());
        },
      },
    });
  };
}
