import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Users (e2e) — tenant-scoped roster, role/status, removal", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);
  const password = "Users123!";

  let adminToken: string;
  let adminId: string;
  let companyId: string;
  let targetUserId: string;

  let otherToken: string;
  let otherCompanyId: string;

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    if (res.status !== 200) throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
    return res.body.data.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);

    const hash = await bcrypt.hash(password, 10);
    const adminEmail = `usr-admin-${suffix}@darrow.test`;
    const admin = await prisma.user.create({ data: { id: `e2e-usr-admin-${suffix}`, email: adminEmail, passwordHash: hash, name: "Admin", nameAr: "" } });
    const company = await prisma.company.create({ data: { id: `e2e-usr-co-${suffix}`, name: "Usr Co", defaultCurrency: "SAR", settings: {}, ownerId: admin.id } });
    await prisma.companyMembership.create({ data: { userId: admin.id, companyId: company.id, role: "ADMIN", status: "ACTIVE" } });
    companyId = company.id;
    adminId = admin.id;
    adminToken = await login(adminEmail);

    const targetEmail = `usr-target-${suffix}@darrow.test`;
    const target = await prisma.user.create({ data: { id: `e2e-usr-target-${suffix}`, email: targetEmail, passwordHash: hash, name: "Target", nameAr: "" } });
    await prisma.companyMembership.create({ data: { userId: target.id, companyId: company.id, role: "EMPLOYEE", status: "ACTIVE" } });
    targetUserId = target.id;

    // Second tenant
    const otherEmail = `usr-other-${suffix}@darrow.test`;
    const other = await prisma.user.create({ data: { id: `e2e-usr-other-${suffix}`, email: otherEmail, passwordHash: hash, name: "Other", nameAr: "" } });
    const otherCo = await prisma.company.create({ data: { id: `e2e-usr-other-co-${suffix}`, name: "Other Co", defaultCurrency: "SAR", settings: {}, ownerId: other.id } });
    await prisma.companyMembership.create({ data: { userId: other.id, companyId: otherCo.id, role: "ADMIN", status: "ACTIVE" } });
    otherCompanyId = otherCo.id;
    otherToken = await login(otherEmail);
    void otherCompanyId;
  });

  afterAll(async () => {
    await prisma.companyMembership.deleteMany({ where: { companyId } });
    await prisma.companyMembership.deleteMany({ where: { companyId: otherCompanyId } });
    await prisma.user.deleteMany({ where: { id: { in: [adminId, targetUserId] } } });
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } });
    await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
    await app.close();
  });

  it("lists company users with role + status", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const ids = res.body.data.map((u: any) => u.id);
    expect(ids).toContain(adminId);
    expect(ids).toContain(targetUserId);
    const target = res.body.data.find((u: any) => u.id === targetUserId);
    expect(target.role).toBe("EMPLOYEE");
  });

  it("updates a user's role", async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/v1/users/${targetUserId}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "MANAGER" })
      .expect(200);
    expect(res.body.data.role).toBe("MANAGER");
  });

  it("rejects an invalid role", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${targetUserId}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "SUPREME" })
      .expect(400);
  });

  it("updates a user's membership status", async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/v1/users/${targetUserId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "SUSPENDED" })
      .expect(200);
    expect(res.body.data.status).toBe("SUSPENDED");
  });

  it("isolates tenants: another company cannot see the user", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/users/${targetUserId}`)
      .set("Authorization", `Bearer ${otherToken}`)
      .expect(404);
  });

  it("removes a user (soft delete + membership removal)", async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/users/${targetUserId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/users/${targetUserId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(404);
  });
});