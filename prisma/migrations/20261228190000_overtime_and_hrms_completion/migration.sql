-- Overtime workflow, session breaks, salary history, contracts, skills,
-- attendance corrections, country leave policies and payroll payment tracking.
-- Additive only.

-- CreateEnum
CREATE TYPE "EmploymentContractType" AS ENUM ('PERMANENT', 'FIXED_TERM', 'PART_TIME', 'PROBATION', 'FREELANCE');

-- CreateEnum
CREATE TYPE "EmploymentContractStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "AttendanceCorrectionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "OvertimeRequestStatus" AS ENUM ('PENDING_PREAPPROVAL', 'PRE_APPROVED', 'REJECTED', 'APPROVED', 'REJECTED_AFTER_WORK');

-- AlterTable
ALTER TABLE "Attendance" ADD COLUMN     "breakMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "breakStartedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "DepartmentTask" ADD COLUMN     "requiredSkills" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "PayrollPayslip" ADD COLUMN     "overtimeRequestIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paidById" TEXT,
ADD COLUMN     "paymentJournalEntryId" TEXT,
ADD COLUMN     "paymentReference" TEXT;

-- AlterTable
ALTER TABLE "PayrollSalaryComponent" ADD COLUMN     "countryKey" TEXT;

-- CreateTable
CREATE TABLE "OvertimePolicy" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "countryKey" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "salaryDivisorDays" INTEGER NOT NULL,
    "standardDailyMinutes" INTEGER NOT NULL,
    "multiplierBasisPoints" INTEGER NOT NULL,
    "minimumOvertimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "maxDailyMinutes" INTEGER,
    "roundingIncrementMinutes" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OvertimePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OvertimeRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "requestedMinutes" INTEGER NOT NULL,
    "scheduledMinutes" INTEGER NOT NULL,
    "breakMinutes" INTEGER NOT NULL,
    "breakCountsAsWork" BOOLEAN NOT NULL,
    "thresholdMinutes" INTEGER NOT NULL,
    "preApprovedMinutes" INTEGER,
    "actualMinutes" INTEGER,
    "approvedMinutes" INTEGER,
    "approvedAmountMinor" INTEGER,
    "currency" TEXT NOT NULL,
    "status" "OvertimeRequestStatus" NOT NULL DEFAULT 'PENDING_PREAPPROVAL',
    "reason" TEXT NOT NULL,
    "managerComment" TEXT,
    "policySnapshot" JSONB NOT NULL,
    "attendanceSnapshot" JSONB,
    "requestedById" TEXT NOT NULL,
    "preApprovedById" TEXT,
    "preApprovedAt" TIMESTAMP(3),
    "finalApprovedById" TEXT,
    "finalApprovedAt" TIMESTAMP(3),
    "payrollRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OvertimeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeSalaryHistory" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "previousSalary" INTEGER,
    "newSalary" INTEGER,
    "currency" TEXT NOT NULL,
    "reason" TEXT,
    "changedById" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeSalaryHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmploymentContract" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "type" "EmploymentContractType" NOT NULL,
    "status" "EmploymentContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "salary" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "endedById" TEXT,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmploymentContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeSkill" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeSkill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceCorrection" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "attendanceId" TEXT,
    "date" DATE NOT NULL,
    "requestedCheckIn" TIMESTAMP(3) NOT NULL,
    "requestedCheckOut" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AttendanceCorrectionStatus" NOT NULL DEFAULT 'PENDING',
    "previousValues" JSONB,
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveCountryPolicy" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "countryKey" TEXT NOT NULL,
    "leaveType" "LeaveType" NOT NULL,
    "annualAllocated" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveCountryPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OvertimePolicy_companyId_isActive_idx" ON "OvertimePolicy"("companyId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "OvertimePolicy_companyId_countryKey_key" ON "OvertimePolicy"("companyId", "countryKey");

-- CreateIndex
CREATE INDEX "OvertimeRequest_companyId_status_date_idx" ON "OvertimeRequest"("companyId", "status", "date");

-- CreateIndex
CREATE INDEX "OvertimeRequest_employeeId_date_idx" ON "OvertimeRequest"("employeeId", "date");

-- CreateIndex
CREATE INDEX "OvertimeRequest_payrollRunId_idx" ON "OvertimeRequest"("payrollRunId");

-- CreateIndex
CREATE UNIQUE INDEX "OvertimeRequest_companyId_employeeId_date_key" ON "OvertimeRequest"("companyId", "employeeId", "date");

-- CreateIndex
CREATE INDEX "EmployeeSalaryHistory_companyId_employeeId_effectiveFrom_idx" ON "EmployeeSalaryHistory"("companyId", "employeeId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "EmploymentContract_companyId_employeeId_status_idx" ON "EmploymentContract"("companyId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "EmployeeSkill_companyId_nameKey_idx" ON "EmployeeSkill"("companyId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeSkill_employeeId_nameKey_key" ON "EmployeeSkill"("employeeId", "nameKey");

-- CreateIndex
CREATE INDEX "AttendanceCorrection_companyId_status_date_idx" ON "AttendanceCorrection"("companyId", "status", "date");

-- CreateIndex
CREATE INDEX "AttendanceCorrection_employeeId_date_idx" ON "AttendanceCorrection"("employeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveCountryPolicy_companyId_countryKey_leaveType_key" ON "LeaveCountryPolicy"("companyId", "countryKey", "leaveType");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_paymentJournalEntryId_key" ON "PayrollRun"("paymentJournalEntryId");

-- AddForeignKey
ALTER TABLE "OvertimePolicy" ADD CONSTRAINT "OvertimePolicy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT "OvertimeRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT "OvertimeRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT "OvertimeRequest_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "OvertimePolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT "OvertimeRequest_payrollRunId_fkey" FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSalaryHistory" ADD CONSTRAINT "EmployeeSalaryHistory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSalaryHistory" ADD CONSTRAINT "EmployeeSalaryHistory_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmploymentContract" ADD CONSTRAINT "EmploymentContract_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmploymentContract" ADD CONSTRAINT "EmploymentContract_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSkill" ADD CONSTRAINT "EmployeeSkill_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSkill" ADD CONSTRAINT "EmployeeSkill_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveCountryPolicy" ADD CONSTRAINT "LeaveCountryPolicy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One live payroll run per period and currency. The previous index allowed a
-- single run per period, so a company paying in Egypt and Saudi Arabia could
-- never pay both.
DROP INDEX IF EXISTS "PayrollRun_company_period_active_key";
CREATE UNIQUE INDEX "PayrollRun_company_period_currency_active_key"
  ON "PayrollRun"("companyId", "periodId", "currency")
  WHERE "deletedAt" IS NULL AND status <> 'CANCELLED';

-- Lateness converts to days by the hour (26 hours at 8 a day are 3.25 days);
-- a whole-number column could only hold a rounded deduction.
ALTER TABLE "DeductionCase" ALTER COLUMN "deductionDays" TYPE DOUBLE PRECISION;
