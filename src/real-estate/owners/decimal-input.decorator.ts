import { registerDecorator, ValidationOptions } from "class-validator";
import { Decimal } from "./money.js";

/**
 * Money and percentage fields arrive as decimal strings (docs/API-REALESTATE.md §0.6: the
 * server speaks strings so a value never passes through a float). A JSON number is accepted too
 * — some clients send `1000` for a whole amount — and both are parsed with the same Decimal
 * constructor, so "1000.005" is rejected for its scale by the service, not silently rounded.
 */
export function IsDecimalInput(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: "isDecimalInput",
      target: object.constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown) {
          if (typeof value === "number") return Number.isFinite(value);
          if (typeof value !== "string") return false;
          const trimmed = value.trim();
          if (trimmed === "") return false;
          try {
            return new Decimal(trimmed).isFinite();
          } catch {
            return false;
          }
        },
        defaultMessage() {
          return `${propertyName} must be a decimal number`;
        },
      },
    });
  };
}
