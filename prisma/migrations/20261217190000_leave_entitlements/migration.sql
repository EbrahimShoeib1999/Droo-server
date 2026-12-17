-- CreateTable
CREATE TABLE "LeaveTypePolicy" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leaveType" "LeaveType" NOT NULL,
    "annualAllocated" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveTypePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeLeaveEntitlement" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leaveType" "LeaveType" NOT NULL,
    "annualAllocated" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeLeaveEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaveTypePolicy_companyId_idx" ON "LeaveTypePolicy"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveTypePolicy_companyId_leaveType_key" ON "LeaveTypePolicy"("companyId", "leaveType");

-- CreateIndex
CREATE INDEX "EmployeeLeaveEntitlement_companyId_idx" ON "EmployeeLeaveEntitlement"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeLeaveEntitlement_employeeId_leaveType_key" ON "EmployeeLeaveEntitlement"("employeeId", "leaveType");

-- AddForeignKey
ALTER TABLE "LeaveTypePolicy" ADD CONSTRAINT "LeaveTypePolicy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeLeaveEntitlement" ADD CONSTRAINT "EmployeeLeaveEntitlement_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeLeaveEntitlement" ADD CONSTRAINT "EmployeeLeaveEntitlement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

