ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'WEB';
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "workedMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "earlyLeaveMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "shiftId" TEXT;

CREATE TABLE IF NOT EXISTS "Shift" (
  "id" TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "graceMinutes" INTEGER NOT NULL DEFAULT 0,
  "workDays" INTEGER[] NOT NULL DEFAULT ARRAY[0,1,2,3,4],
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Shift_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "Shift_companyId_isActive_idx" ON "Shift"("companyId", "isActive");

CREATE TABLE IF NOT EXISTS "EmployeeShiftAssignment" (
  "id" TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmployeeShiftAssignment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EmployeeShiftAssignment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EmployeeShiftAssignment_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EmployeeShiftAssignment_companyId_employeeId_isActive_idx" ON "EmployeeShiftAssignment"("companyId", "employeeId", "isActive");
CREATE INDEX IF NOT EXISTS "EmployeeShiftAssignment_shiftId_idx" ON "EmployeeShiftAssignment"("shiftId");

-- one payroll run per period, and a cancelled run does not block a rerun
CREATE UNIQUE INDEX IF NOT EXISTS "PayrollRun_company_period_active_key"
  ON "PayrollRun"("companyId", "periodId")
  WHERE "deletedAt" IS NULL AND status <> 'CANCELLED';
