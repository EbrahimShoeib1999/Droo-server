import { weekdayIn } from "../common/company-time.js";

interface AssignmentLike {
  scope: string;
  employeeId: string | null;
  department: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

/**
 * The assignment in force for an employee on a day. The employee's own
 * assignment always beats the department's, whatever order they were stored in.
 */
export function findScheduleAssignment<T extends AssignmentLike>(
  assignments: readonly T[],
  employeeId: string,
  departments: ReadonlyArray<string | null | undefined>,
  dateIso: string,
): T | null {
  const inForce = assignments.filter((a) => {
    const from = a.effectiveFrom.toISOString().slice(0, 10);
    const to = a.effectiveTo ? a.effectiveTo.toISOString().slice(0, 10) : "9999-12-31";
    return dateIso >= from && dateIso <= to;
  });
  return (
    inForce.find((a) => a.scope === "employee" && a.employeeId === employeeId) ??
    inForce.find(
      (a) => a.scope === "group" && Boolean(a.department) && departments.includes(a.department),
    ) ??
    null
  );
}

export interface WorkingWindow {
  startMinutes: number;
  endMinutes: number;
  graceMinutes: number;
  /** Latest start that is still on time; equals startMinutes without a flexible window. */
  latestStartMinutes: number;
  workingDays: number[];
  timezone: string;
}

const minutesOf = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
};

/** The working day an assignment describes, with its overrides applied; null when unusable. */
export function workingWindow(assignment: {
  snapshot: unknown;
  overrides: unknown;
}): WorkingWindow | null {
  const values = {
    ...((assignment.snapshot as Record<string, unknown> | null) ?? {}),
    ...((assignment.overrides as Record<string, unknown> | null) ?? {}),
  };
  const startMinutes = minutesOf(values.startTime);
  const endMinutes = minutesOf(values.endTime);
  if (startMinutes === null || endMinutes === null) return null;
  const timezone =
    typeof values.timezone === "string" && values.timezone ? values.timezone : "Asia/Riyadh";
  const flexible = Array.isArray(values.flexibleStartWindow)
    ? minutesOf(values.flexibleStartWindow[1])
    : null;
  return {
    startMinutes,
    endMinutes,
    graceMinutes: Number.isInteger(values.graceMinutes) ? (values.graceMinutes as number) : 0,
    latestStartMinutes: Math.max(startMinutes, flexible ?? startMinutes),
    workingDays: Array.isArray(values.workingDays) ? (values.workingDays as number[]) : [],
    timezone,
  };
}

export function isWorkingDay(window: WorkingWindow, at: Date): boolean {
  return window.workingDays.includes(weekdayIn(at, window.timezone));
}
