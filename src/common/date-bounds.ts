/**
 * A date without a time ("2026-12-17") names a calendar day, not an instant.
 * `new Date("2026-12-17")` is the first millisecond of that day, so using it as
 * an upper bound silently dropped everything recorded that day - a report run
 * today left out today's entries. Report and list bounds go through here:
 * a date-only value is widened to the whole day, and a full timestamp is used
 * exactly as given.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function startOfDay(value: string | Date): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (typeof value === "string" && DATE_ONLY.test(value.trim())) {
    date.setUTCHours(0, 0, 0, 0);
  }
  return date;
}

export function endOfDay(value: string | Date): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (typeof value === "string" && DATE_ONLY.test(value.trim())) {
    date.setUTCHours(23, 59, 59, 999);
  }
  return date;
}

/** A query bound: "start" for lower bounds, "end" for upper bounds. */
export function dayBound(
  value: string | Date | null | undefined,
  edge: "start" | "end",
): Date | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  return edge === "end" ? endOfDay(value) : startOfDay(value);
}
