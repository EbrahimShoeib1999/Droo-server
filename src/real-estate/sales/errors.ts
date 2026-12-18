import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";

/**
 * Field-keyed errors, the shape the forms read:
 *   { message, statusCode, errors: { "amount": ["..."] } }
 * Keys are the request body paths, so a screen can put the message under the
 * field that caused it instead of showing one toast for the whole form.
 */
export function fieldError(field: string, message: string, httpMessage = "Validation failed"): BadRequestException {
  return new BadRequestException({ message: httpMessage, errors: { [field]: [message] } });
}

export function fieldsError(errors: Record<string, string[]>, httpMessage = "Validation failed"): BadRequestException {
  return new BadRequestException({ message: httpMessage, errors });
}

/**
 * A conflict that is not tied to one field ("the unit already has a live sale
 * contract") is reported under `_form`, per the approved API contract.
 */
export function conflictError(message: string, errors?: Record<string, string[]>): ConflictException {
  return new ConflictException({ message, errors: errors ?? { _form: [message] } });
}

export function notFound(what: string): NotFoundException {
  return new NotFoundException({ message: `${what} not found` });
}
