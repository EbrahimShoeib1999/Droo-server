-- CreateEnum
CREATE TYPE "AttendanceCheckMode" AS ENUM ('GEOFENCE', 'FLEXIBLE');

-- AlterTable: Employee attendance configuration (People domain)
ALTER TABLE "Employee" ADD COLUMN "attendanceCheckMode" "AttendanceCheckMode" NOT NULL DEFAULT 'FLEXIBLE';
ALTER TABLE "Employee" ADD COLUMN "allowRemoteTimer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Employee" ADD COLUMN "workType" TEXT;

-- AlterTable: Attendance runtime + geo validation trail
ALTER TABLE "Attendance" ADD COLUMN "shiftStatus" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "attendanceTimezone" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "userId" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "checkInLat" DOUBLE PRECISION;
ALTER TABLE "Attendance" ADD COLUMN "checkInLng" DOUBLE PRECISION;
ALTER TABLE "Attendance" ADD COLUMN "checkInLocationId" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "checkInLocationName" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "checkInDistanceMeters" INTEGER;
ALTER TABLE "Attendance" ADD COLUMN "checkOutLat" DOUBLE PRECISION;
ALTER TABLE "Attendance" ADD COLUMN "checkOutLng" DOUBLE PRECISION;
ALTER TABLE "Attendance" ADD COLUMN "checkOutLocationId" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "checkOutLocationName" TEXT;
ALTER TABLE "Attendance" ADD COLUMN "checkOutDistanceMeters" INTEGER;

-- CreateTable
CREATE TABLE "WorkLocation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "radiusMeters" INTEGER NOT NULL DEFAULT 150,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "geofenceEnabled" BOOLEAN NOT NULL DEFAULT true,
    "requireGps" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "WorkLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeWorkLocation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "workLocationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeWorkLocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkLocation_companyId_isActive_idx" ON "WorkLocation"("companyId", "isActive");

-- CreateIndex
CREATE INDEX "WorkLocation_deletedAt_idx" ON "WorkLocation"("deletedAt");

-- CreateIndex
CREATE INDEX "EmployeeWorkLocation_companyId_employeeId_idx" ON "EmployeeWorkLocation"("companyId", "employeeId");

-- CreateIndex
CREATE INDEX "EmployeeWorkLocation_workLocationId_idx" ON "EmployeeWorkLocation"("workLocationId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeWorkLocation_employeeId_workLocationId_key" ON "EmployeeWorkLocation"("employeeId", "workLocationId");

-- AddForeignKey
ALTER TABLE "WorkLocation" ADD CONSTRAINT "WorkLocation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeWorkLocation" ADD CONSTRAINT "EmployeeWorkLocation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeWorkLocation" ADD CONSTRAINT "EmployeeWorkLocation_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeWorkLocation" ADD CONSTRAINT "EmployeeWorkLocation_workLocationId_fkey" FOREIGN KEY ("workLocationId") REFERENCES "WorkLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;