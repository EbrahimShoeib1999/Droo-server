// A date-only query bound names a whole day: "to=2026-12-17" has to include a
// session recorded at 19:46 on the 17th. Run: node scripts/date-bounds-check.mjs
import { dayBound, startOfDay, endOfDay } from "../dist/src/common/date-bounds.js";

const failures = [];
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
};

const evening = new Date("2026-12-17T19:46:00.000Z");
const end = dayBound("2026-12-17", "end");
const start = dayBound("2026-12-17", "start");
check("end of day covers an evening session", end >= evening, `end=${end?.toISOString()}`);
check("end of day is the last millisecond", end.toISOString() === "2026-12-17T23:59:59.999Z", end.toISOString());
check("start of day is midnight", start.toISOString() === "2026-12-17T00:00:00.000Z", start.toISOString());
check("a session inside the day is within the bound", evening >= start && evening <= end);

const exact = dayBound("2026-12-17T10:30:00.000Z", "end");
check("a full timestamp is used as given", exact.toISOString() === "2026-12-17T10:30:00.000Z", exact.toISOString());
check("missing bounds stay undefined", dayBound(undefined, "end") === undefined && dayBound("", "start") === undefined);

const nextDayEnd = dayBound("2026-12-18", "end");
check("the next day's end is later than today's", nextDayEnd > end);
check("yesterday's end excludes a session today", dayBound("2026-12-16", "end") < evening);

const dateObject = new Date("2026-12-17T19:46:00.000Z");
check("a Date is not widened", endOfDay(dateObject).toISOString() === dateObject.toISOString());
check("startOfDay keeps a Date's time", startOfDay(dateObject).toISOString() === dateObject.toISOString());

if (failures.length > 0) {
  console.error("[date-bounds] FAIL");
  for (const failure of failures) console.error("  -", failure);
  process.exit(1);
}
console.log("[date-bounds] PASS — a date-only bound covers the whole day, a timestamp is kept as given");
