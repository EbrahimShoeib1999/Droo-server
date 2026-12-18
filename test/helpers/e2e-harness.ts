import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app-setup.js";
import { PrismaService } from "../../src/common/prisma.service.js";
import { assertSafeToWrite } from "../../src/common/db-safety.js";

export const PASSWORD = "E2ePass123!";

export interface Tenant {
  token: string;
  companyId: string;
  userId: string;
  planId: string;
  email: string;
}

export async function bootApp(): Promise<{ app: INestApplication; prisma: PrismaService }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  // rawBody: the WhatsApp webhook verifies Meta HMAC over the exact request bytes.
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  const prisma = moduleRef.get(PrismaService);
  // SAFETY: aborts before any write if flags/identity are not a disposable DB.
  await assertSafeToWrite(async () => {
    const rows = await prisma.$queryRawUnsafe("SELECT current_database() AS db");
    return (rows as any)[0].db;
  });
  return { app, prisma };
}

export async function login(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post("/api/v1/auth/login")
    .send({ email, password: PASSWORD });
  if (res.status !== 200) {
    throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return res.body.data.accessToken;
}

/** Provision an isolated tenant (A or B) with a plan + module entitlement. */
export async function provisionTenant(
  app: INestApplication,
  prisma: PrismaService,
  label: string,
  suffix: string,
  moduleKey: string,
): Promise<Tenant> {
  // login lowercases the address, so the seeded user must be lowercase too.
  const email = `e2e-${label}-${suffix}@darrow.test`.toLowerCase();
  const hash = await bcrypt.hash(PASSWORD, 10);
  const user = await prisma.user.create({
    data: { id: `e2e-u-${label}-${suffix}`, email, passwordHash: hash, name: label },
  });
  const company = await prisma.company.create({
    data: {
      id: `e2e-co-${label}-${suffix}`,
      name: `E2E ${label}`,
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
      code: `E2E_${label}_${suffix}`,
      name: `E2E ${label}`,
      priceMonthly: 0,
      maxUsers: 50,
      maxBranches: 5,
      storageQuotaMb: 10240,
      trialDays: 14,
      isPublic: true,
      isActive: true,
    },
  });
  await prisma.moduleCatalog.upsert({
    where: { key: moduleKey },
    update: { isActive: true },
    create: { key: moduleKey, name: moduleKey, isActive: true },
  });
  await prisma.planEntitlement.create({
    data: { planId: plan.id, moduleKey, isIncluded: true },
  });
  await prisma.companyModule.create({
    data: { companyId: company.id, moduleKey, isEnabled: true },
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
  return { token: await login(app, email), companyId: company.id, userId: user.id, planId: plan.id, email };
}

/**
 * Delete ONLY records owned by the given tenants. Strict companyId/userId/planId
 * filters — never a broad deleteMany.
 */
export async function cleanupTenant(prisma: PrismaService, t: Tenant): Promise<void> {
  const cid = t.companyId;
  // Child/related rows first (best-effort, scoped strictly by companyId).
  await prisma.appNotification.deleteMany({ where: { companyId: cid } });
  await prisma.notificationPreference.deleteMany({ where: { companyId: cid } });
  await prisma.chatMessage.deleteMany({ where: { conversation: { companyId: cid } } });
  await prisma.chatParticipant.deleteMany({ where: { conversation: { companyId: cid } } });
  await prisma.chatConversation.deleteMany({ where: { companyId: cid } });
  await prisma.userPresence.deleteMany({ where: { companyId: cid } });
  await prisma.meeting.deleteMany({ where: { companyId: cid } });
  await prisma.remPayment.deleteMany({ where: { companyId: cid } });
  await prisma.remInstallment.deleteMany({ where: { companyId: cid } });
  await prisma.remLease.deleteMany({ where: { companyId: cid } });
  await prisma.remUnit.deleteMany({ where: { companyId: cid } });
  await prisma.remBuilding.deleteMany({ where: { companyId: cid } });
  await prisma.remProperty.deleteMany({ where: { companyId: cid } });
  await prisma.fmWorkOrder.deleteMany({ where: { companyId: cid } });
  await prisma.fmPmSchedule.deleteMany({ where: { companyId: cid } });
  await prisma.fmAsset.deleteMany({ where: { companyId: cid } });
  await prisma.fmFacility.deleteMany({ where: { companyId: cid } });
  await prisma.fmVendor.deleteMany({ where: { companyId: cid } });
  await prisma.mktDeliverable.deleteMany({ where: { companyId: cid } });
  await prisma.mktExpense.deleteMany({ where: { companyId: cid } });
  await prisma.mktCampaign.deleteMany({ where: { companyId: cid } });
  await prisma.automationEvent.deleteMany({ where: { companyId: cid } });
  await prisma.customModuleRecord.deleteMany({ where: { companyId: cid } });
  await prisma.customModuleDefinition.deleteMany({ where: { companyId: cid } });
  await prisma.companyModule.deleteMany({ where: { companyId: cid } });
  await prisma.subscription.deleteMany({ where: { companyId: cid } });
  await prisma.companyMembership.deleteMany({ where: { companyId: cid } });
  await prisma.employee.deleteMany({ where: { companyId: cid } });
  await prisma.attendance.deleteMany({ where: { companyId: cid } });
  await prisma.company.deleteMany({ where: { id: cid } });
  await prisma.planEntitlement.deleteMany({ where: { planId: t.planId } });
  await prisma.subscriptionPlan.deleteMany({ where: { id: t.planId } });
  await prisma.user.deleteMany({ where: { id: t.userId } });
}