import { readFileSync } from "node:fs";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../src/common/prisma.service.js";
import { bootApp, cleanupTenant, login, PASSWORD, provisionTenant, Tenant } from "./helpers/e2e-harness.js";

/**
 * The parts of the access-control work that only a real Postgres can prove: row
 * locks, the raw locking query, and the portalAccess migration.
 *
 * Skipped unless DATABASE_URL in the shell names a disposable database on this
 * machine. The check comes before the app boots, because booting loads .env.
 */
const url = process.env.DATABASE_URL ?? "";
const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const enabled = isLocal && process.env.E2E_DISPOSABLE_DB === "true" && process.env.E2E_ALLOW_DB_WRITES === "true";

(enabled ? describe : describe.skip)("Access control (e2e)", () => {
  const suffix = Date.now().toString(36);
  let app: INestApplication;
  let prisma: PrismaService;
  let tenant: Tenant;
  const extra: string[] = [];

  async function addMember(name: string, role: string, data: object = {}) {
    const id = `e2e-ac-${name}-${suffix}`;
    const email = `${id}@darrow.test`;
    await prisma.user.create({ data: { id, email, name, passwordHash: await bcrypt.hash(PASSWORD, 4) } });
    await prisma.companyMembership.create({
      data: { userId: id, companyId: tenant.companyId, role: role as any, status: "ACTIVE", ...data },
    });
    extra.push(id);
    return { id, email };
  }
  const setRole = (token: string, id: string, role: string) =>
    request(app.getHttpServer()).patch(`/api/v1/users/${id}/role`).set("Authorization", `Bearer ${token}`).send({ role });

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    tenant = await provisionTenant(app, prisma, "ac", suffix, "hr_core");
  });

  afterAll(async () => {
    if (tenant) {
      await cleanupTenant(prisma, tenant);
      await prisma.user.deleteMany({ where: { id: { in: extra } } });
    }
    await app?.close();
  });

  it("two simultaneous demotions of the last two admins leave one", async () => {
    // The owner is not an admin here, so the two members are the only admins.
    await prisma.companyMembership.update({
      where: { userId: tenant.userId },
      data: { role: "EMPLOYEE", customPermissions: ["company.manage"] },
    });
    const a = await addMember("a", "ADMIN");
    const b = await addMember("b", "ADMIN");
    const token = await login(app, tenant.email);
    for (let round = 0; round < 10; round += 1) {
      await prisma.companyMembership.updateMany({ where: { userId: { in: [a.id, b.id] } }, data: { role: "ADMIN" } });
      const results = await Promise.all([setRole(token, a.id, "EMPLOYEE"), setRole(token, b.id, "EMPLOYEE")]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(
        await prisma.companyMembership.count({ where: { companyId: tenant.companyId, status: "ACTIVE", role: "ADMIN" } }),
      ).toBe(1);
    }
  });

  it("two admins demoting each other at the same moment leave one", async () => {
    // The owner is not an admin here either.
    await prisma.companyMembership.update({ where: { userId: tenant.userId }, data: { role: "EMPLOYEE" } });
    await prisma.companyMembership.updateMany({
      where: { companyId: tenant.companyId, role: { in: ["ADMIN", "SUPER_ADMIN"] } },
      data: { role: "EMPLOYEE" },
    });
    const c = await addMember("c", "ADMIN");
    const d = await addMember("d", "ADMIN");
    const [tokenC, tokenD] = [await login(app, c.email), await login(app, d.email)];
    for (let round = 0; round < 10; round += 1) {
      await prisma.companyMembership.updateMany({ where: { userId: { in: [c.id, d.id] } }, data: { role: "ADMIN" } });
      const results = await Promise.all([setRole(tokenC, d.id, "EMPLOYEE"), setRole(tokenD, c.id, "EMPLOYEE")]);
      // The second one is refused as no longer an admin, or as removing the last one.
      const [won, lost] = results.map((r) => r.status).sort();
      expect(won).toBe(200);
      expect([403, 409]).toContain(lost);
      expect(
        await prisma.companyMembership.count({
          where: { companyId: tenant.companyId, status: "ACTIVE", role: { in: ["ADMIN", "SUPER_ADMIN"] } },
        }),
      ).toBe(1);
    }
  });

  it("the portalAccess migration cleans every stored form and is repeatable", async () => {
    const cases: Array<[string, any, any]> = [
      ["bare", ["crm"], ["crm"]],
      ["atoms", ["portals.crm", "crm", "portals.chat"], ["chat", "crm"]],
      ["empty", [], null],
      ["flag", true, null],
      ["unset", undefined, null],
    ];
    for (const [name, stored] of cases) await addMember(`mig-${name}`, "VIEWER", { portalAccess: stored });
    const statements = readFileSync("prisma/migrations/20261227120000_normalize_portal_access/migration.sql", "utf8")
      .split(/;\s*$/m)
      .filter((sql) => sql.trim());
    for (let run = 0; run < 2; run += 1) {
      for (const sql of statements) await prisma.$executeRawUnsafe(sql);
      for (const [name, , expected] of cases) {
        const row = await prisma.companyMembership.findUnique({ where: { userId: `e2e-ac-mig-${name}-${suffix}` } });
        expect([name, row!.portalAccess]).toEqual([name, expected]);
      }
    }
  });
});
