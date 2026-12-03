import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const suffix = Date.now().toString(36);
const email = `attendance-e2e-${suffix}@darrow.test`;
const password = "AttendE2E123!";

async function main() {
  const hash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      id: `att-e2e-u-${suffix}`,
      email,
      passwordHash: hash,
      name: "Attendance E2E",
      nameAr: "حضور",
      onboardingStatus: "active",
    },
  });
  const company = await prisma.company.create({
    data: {
      id: `att-e2e-co-${suffix}`,
      name: `Attendance E2E Co ${suffix}`,
      defaultCurrency: "SAR",
      settings: {},
      ownerId: user.id,
    },
  });
  await prisma.companyMembership.create({
    data: { userId: user.id, companyId: company.id, role: "ADMIN", status: "ACTIVE" },
  });
  const plan = await prisma.subscriptionPlan.create({
    data: {
      code: `ATT_E2E_${suffix}`,
      name: `Att E2E ${suffix}`,
      priceMonthly: 10000,
      maxUsers: 50,
      maxBranches: 5,
      storageQuotaMb: 10240,
      trialDays: 14,
      isPublic: true,
      isActive: true,
    },
  });
  await prisma.moduleCatalog.upsert({
    where: { key: "hr_core" },
    update: { isActive: true },
    create: { key: "hr_core", name: "HR", isActive: true },
  });
  await prisma.planEntitlement.create({
    data: { planId: plan.id, moduleKey: "hr_core", isIncluded: true },
  });
  await prisma.companyModule.create({
    data: { companyId: company.id, moduleKey: "hr_core", isEnabled: true },
  });
  await prisma.subscription.create({
    data: {
      companyId: company.id,
      planId: plan.id,
      status: "ACTIVE",
      billingInterval: "MONTHLY",
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    },
  });
  const employee = await prisma.employee.create({
    data: {
      userId: user.id,
      companyId: company.id,
      employeeNumber: `ATT-E2E-EMP-${suffix}`,
      jobTitle: "Dev",
      jobTitleAr: "مطور",
      joiningDate: new Date(),
      salary: 1000000,
      currency: "SAR",
      employmentStatus: "ACTIVE",
      attendanceCheckMode: "GEOFENCE",
      requireGps: true,
      geofenceEnabled: true,
    },
  });
  // Work location centered on the Playwright geolocation we will grant.
  const loc = await prisma.workLocation.create({
    data: {
      companyId: company.id,
      name: `E2E Office ${suffix}`,
      lat: 24.7136,
      lng: 46.6753,
      radiusMeters: 500,
      isActive: true,
      geofenceEnabled: true,
    },
  });
  await prisma.employeeWorkLocation.create({
    data: { companyId: company.id, employeeId: employee.id, workLocationId: loc.id },
  });

  console.log(JSON.stringify({ email, password, companyId: company.id, employeeId: employee.id, locationId: loc.id, suffix }));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());