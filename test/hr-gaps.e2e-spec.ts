import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";
import { assertSafeToWrite } from "../src/common/db-safety";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("HR Gaps (e2e) — Leave Balances & Attendance Late Policies", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);

  const email = `hr-gaps-${suffix}@darrow.test`;
  const email2 = `hr-gaps-appr-${suffix}@darrow.test`;
  const password = "HrGaps123!";
  let token: string;
  let token2: string;
  let userId: string;
  let userId2: string;
  let companyId: string;
  let branchId: string;
  let employeeId: string;
  const year = new Date().getFullYear();

  async function registerAndLogin() {
    const regRes = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({ email, password, name: "HR Gaps User", companyName: `HR Gaps Co ${suffix}` });
    expect(regRes.status).toBe(201);
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    expect(loginRes.status).toBe(200);
    return {
      token: loginRes.body.data.accessToken,
      userId: loginRes.body.data.user.id,
      companyId: loginRes.body.data.user.companyId,
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await assertSafeToWrite(async () => {
      const rows = await prisma.$queryRawUnsafe<Array<{ db: string }>>("SELECT current_database() AS db");
      return rows[0].db;
    });

    const a = await registerAndLogin();
    token = a.token;
    userId = a.userId;
    companyId = a.companyId;

    // Promote to ADMIN for people.manage_employees / people.approve_leave.
    await prisma.companyMembership.update({
      where: { userId },
      data: { role: "ADMIN" },
    });
    const relogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    token = relogin.body.data.accessToken;

    const branch = await prisma.branch.create({
      data: { id: uuidv4(), companyId, name: `Branch ${suffix}` },
    });
    branchId = branch.id;

    const emp = await prisma.employee.create({
      data: {
        userId,
        companyId,
        branchId,
        employeeNumber: `EMP-G-${suffix}`,
        jobTitle: "Engineer",
        jobTitleAr: "مهندس",
        joiningDate: new Date(),
        salary: 1000000,
        currency: "SAR",
      },
    });
    employeeId = emp.id;

    // Second user (approver) in the same company with ADMIN role, created
    // directly in DB so they can approve without self-approval conflict.
    const passwordHash2 = await bcrypt.hash(password, 12);
    const user2 = await prisma.user.create({
      data: { id: uuidv4(), email: email2, passwordHash: passwordHash2, name: "HR Gaps Approver" },
    });
    userId2 = user2.id;
    await prisma.companyMembership.create({
      data: { userId: userId2, companyId, role: "ADMIN" },
    });
    const login2 = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: email2, password });
    token2 = login2.body.data.accessToken;
  });

  afterAll(async () => {
    if (companyId) {
      await prisma.employeeLeaveBalance.deleteMany({ where: { companyId } });
      await prisma.leaveRequest.deleteMany({ where: { companyId } });
      await prisma.attendance.deleteMany({ where: { companyId } });
      await prisma.attendanceLatePolicy.deleteMany({ where: { companyId } });
      await prisma.employee.deleteMany({ where: { companyId } });
      await prisma.branch.deleteMany({ where: { companyId } });
      await prisma.companyMembership.deleteMany({ where: { userId: { in: [userId, userId2] } } });
      await prisma.user.deleteMany({ where: { id: { in: [userId, userId2] } } });
      await prisma.company.deleteMany({ where: { id: companyId } });
    }
    await app.close();
  });

  describe("Leave Balances", () => {
    let balanceId: string;

    it("rejects unauthenticated access", async () => {
      await request(app.getHttpServer()).get("/api/v1/hr/leave-balances").expect(401);
    });

    it("creates a leave balance allocation", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/leave-balances")
        .set("Authorization", `Bearer ${token}`)
        .send({ employeeId, companyId, leaveType: "ANNUAL", year, allocated: 10 })
        .expect(201);
      balanceId = res.body.data.id;
      expect(res.body.data.allocatedDays).toBe(10);
      expect(res.body.data.remainingDays).toBe(10);
    });

    it("lists leave balances", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/leave-balances")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      const found = res.body.data.find((b: any) => b.id === balanceId);
      expect(found).toBeDefined();
      expect(found.remainingDays).toBe(10);
    });

    it("rejects invalid allocated amount", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/hr/leave-balances")
        .set("Authorization", `Bearer ${token}`)
        .send({ employeeId, companyId, leaveType: "ANNUAL", year, allocated: -5 })
        .expect(400);
    });

    it("tracks pending then used through approval", async () => {
      // Create a 4-day leave request -> pending 4.
      const start = new Date();
      const end = new Date(start.getTime() + 3 * 86400000);
      const createRes = await request(app.getHttpServer())
        .post("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${token}`)
        .send({
          employeeId,
          companyId,
          type: "ANNUAL",
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          reason: "Vacation",
        })
        .expect(201);
      const leaveId = createRes.body.data.id;

      let bal = await prisma.employeeLeaveBalance.findUnique({ where: { id: balanceId } });
      expect(bal?.pending).toBe(400); // 4 days * 100

      // Approve (as a different admin) -> pending 0, used 4.
      await request(app.getHttpServer())
        .put(`/api/v1/hr/leave-requests/${leaveId}`)
        .set("Authorization", `Bearer ${token2}`)
        .send({ status: "APPROVED" })
        .expect(200);

      bal = await prisma.employeeLeaveBalance.findUnique({ where: { id: balanceId } });
      expect(bal?.pending).toBe(0);
      expect(bal?.used).toBe(400);
    });

    it("rejects a leave request exceeding the remaining balance", async () => {
      // Remaining is 6 days (10 - 4 used). Request 8 days -> 400. Another month
      // of the same year, so the dates never overlap the approved request above.
      const now = new Date();
      const start = new Date(Date.UTC(now.getFullYear(), (now.getMonth() + 6) % 12, 5));
      const end = new Date(start.getTime() + 7 * 86400000);
      await request(app.getHttpServer())
        .post("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${token}`)
        .send({
          employeeId,
          companyId,
          type: "ANNUAL",
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          reason: "Too long",
        })
        .expect(400);
    });
  });

  describe("Attendance Late Policies", () => {
    let policyId: string;

    it("creates a company-wide late policy", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance-late-policies")
        .set("Authorization", `Bearer ${token}`)
        .send({
          branchId: null,
          enabled: true,
          standardStartTime: "08:00",
          gracePeriodMinutes: 0,
          timezone: "Asia/Riyadh",
        })
        .expect(201);
      policyId = res.body.data.id;
      expect(res.body.data.standardStartTime).toBe("08:00");
    });

    it("computes late minutes from the configured start time", async () => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const checkIn = new Date(`${day}T08:30:00+03:00`);

      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${token}`)
        .send({
          employeeId,
          companyId,
          date: date.toISOString(),
          checkIn: checkIn.toISOString(),
          status: "present",
        })
        .expect(201);
      expect(res.body.data.lateMinutes).toBe(30);
    });

    it("applies grace period", async () => {
      // Update policy to 09:00 with 10 min grace.
      await request(app.getHttpServer())
        .put(`/api/v1/hr/attendance-late-policies/${policyId}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ standardStartTime: "09:00", gracePeriodMinutes: 10, enabled: true })
        .expect(200);

      // Use a distinct day to avoid the unique (employee, date) constraint.
      const date = new Date();
      date.setDate(date.getDate() + 1);
      date.setHours(0, 0, 0, 0);
      const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const checkIn = new Date(`${day}T09:15:00+03:00`);

      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${token}`)
        .send({
          employeeId,
          companyId,
          date: date.toISOString(),
          checkIn: checkIn.toISOString(),
          status: "present",
        })
        .expect(201);
      expect(res.body.data.lateMinutes).toBe(5);
    });

    it("rejects an invalid start time format", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/hr/attendance-late-policies")
        .set("Authorization", `Bearer ${token}`)
        .send({ standardStartTime: "25:99" })
        .expect(400);
    });
  });
});