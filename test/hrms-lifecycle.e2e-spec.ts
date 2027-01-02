import { INestApplication } from "@nestjs/common";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../src/common/prisma.service";
import { bootApp, cleanupTenant, login, PASSWORD, provisionTenant, type Tenant } from "./helpers/e2e-harness";

/**
 * One month in a company with staff in Egypt and Saudi Arabia: hire, contract,
 * attendance with a break, a correction, leave, overtime from request to
 * payslip, payroll to ledger to payment.
 */
describe("HRMS lifecycle (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Tenant;
  let outsider: Tenant;
  const suffix = Date.now().toString(36);
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const people: Record<string, { userId: string; employeeId: string; token: string }> = {};

  const api = (method: "get" | "post" | "put" | "patch" | "delete", path: string, token: string, body?: object) => {
    const req = request(app.getHttpServer())[method](`/api/v1${path}`).set("Authorization", `Bearer ${token}`);
    return body ? req.send(body) : req;
  };

  async function addPerson(key: string, role: string, extra: Record<string, unknown>) {
    const email = `e2e-hrms-${key}-${suffix}@darrow.test`;
    const user = await prisma.user.create({
      data: { id: `e2e-hrms-${key}-${suffix}`, email, name: key, passwordHash: await bcrypt.hash(PASSWORD, 4) },
    });
    await prisma.companyMembership.create({
      data: { userId: user.id, companyId: admin.companyId, role: role as never, status: "ACTIVE" },
    });
    const employee = await prisma.employee.create({
      data: {
        userId: user.id,
        companyId: admin.companyId,
        employeeNumber: `E2E-${key}-${suffix}`,
        jobTitle: key,
        joiningDate: new Date("2020-01-01"),
        ...extra,
      } as never,
    });
    people[key] = { userId: user.id, employeeId: employee.id, token: await login(app, email) };
  }

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    admin = await provisionTenant(app, prisma, "hrms", suffix, "hr_core");
    outsider = await provisionTenant(app, prisma, "hrmsx", suffix, "hr_core");
    for (const moduleKey of ["payroll", "tasks", "finance"]) {
      await prisma.moduleCatalog.upsert({
        where: { key: moduleKey },
        update: { isActive: true },
        create: { key: moduleKey, name: moduleKey, isActive: true },
      });
      await prisma.planEntitlement.create({ data: { planId: admin.planId, moduleKey, isIncluded: true } });
      await prisma.companyModule.create({ data: { companyId: admin.companyId, moduleKey, isEnabled: true } });
    }
    await prisma.company.update({ where: { id: admin.companyId }, data: { timezone: "Asia/Riyadh" } });
    await addPerson("manager", "MANAGER", { country: "SA", currency: "SAR" });
    await addPerson("saudi", "EMPLOYEE", {
      country: "Saudi Arabia",
      currency: "SAR",
      salary: 900000,
      managerId: people.manager.employeeId,
    });
    await addPerson("egyptian", "EMPLOYEE", { country: "مصر", currency: "EGP", salary: 3000000 });
    await addPerson("peer", "MANAGER", { country: "SA", currency: "SAR" });

    for (const [code, type] of [["5101", "EXPENSE"], ["2200", "LIABILITY"], ["1120", "ASSET"]] as const) {
      await prisma.account.create({
        data: { companyId: admin.companyId, code, name: code, type, subType: "current" },
      });
    }
    await prisma.journal.create({
      data: { companyId: admin.companyId, code: "PAY", name: "Payroll" },
    });
  }, 120000);

  afterAll(async () => {
    if (admin) {
      const where = { companyId: admin.companyId };
      await prisma.overtimeRequest.deleteMany({ where });
      await prisma.payrollRun.deleteMany({ where });
      await prisma.payrollPeriod.deleteMany({ where });
      await prisma.departmentTask.deleteMany({ where });
      await prisma.journalEntry.deleteMany({ where });
      await cleanupTenant(prisma, admin);
      await prisma.user.deleteMany({ where: { id: { in: Object.values(people).map((p) => p.userId) } } });
    }
    if (outsider) await cleanupTenant(prisma, outsider);
    await app?.close();
  });

  describe("employee records", () => {
    it("keeps salary, country, manager and currency when hiring by email, and opens the salary history", async () => {
      const email = `e2e-hrms-hire-${suffix}@darrow.test`;
      const res = await api("post", "/hr/employees", admin.token, {
        companyId: admin.companyId,
        email,
        firstName: "New",
        lastName: "Hire",
        jobTitle: "Designer",
        country: "EG",
        currency: "EGP",
        salary: 1250000,
        managerId: people.manager.employeeId,
      });
      expect(res.status).toBe(201);
      const row = await prisma.employee.findUniqueOrThrow({
        where: { id: res.body.data.id },
        include: { salaryHistory: true },
      });
      expect(row).toMatchObject({
        salary: 1250000,
        currency: "EGP",
        country: "EG",
        managerId: people.manager.employeeId,
      });
      expect(row.salaryHistory).toHaveLength(1);
      await prisma.employee.delete({ where: { id: row.id } });
      await prisma.user.delete({ where: { id: row.userId } });
    });

    it("creates the department named at hire once, and hides salaries from colleagues", async () => {
      for (const id of [people.saudi.employeeId, people.egyptian.employeeId]) {
        await api("put", `/hr/employees/${id}`, admin.token, { department: " Studio " }).expect(200);
      }
      expect(await prisma.department.count({ where: { companyId: admin.companyId, name: "Studio" } })).toBe(1);
      await prisma.employee.update({ where: { id: people.manager.employeeId }, data: { salary: 7654321 } });
      const seen = await api("get", "/hr/employees", people.egyptian.token);
      expect(seen.status).toBe(200);
      expect(JSON.stringify(seen.body)).not.toContain("7654321");
      await prisma.employee.update({ where: { id: people.manager.employeeId }, data: { salary: null } });
    });

    it("records salary changes and refuses a reporting line that loops", async () => {
      const id = people.saudi.employeeId;
      const res = await api("put", `/hr/employees/${id}`, admin.token, {
        salary: 960000,
        salaryChangeReason: "Annual review",
        skills: [{ name: "React", level: 90 }, { name: "SQL", level: 40 }],
      });
      expect(res.status).toBe(200);
      const history = await api("get", `/hr/employees/${id}/salary-history`, people.saudi.token);
      expect(history.body.data[0]).toMatchObject({ previousSalary: 900000, newSalary: 960000, reason: "Annual review" });
      await api("get", `/hr/employees/${id}/salary-history`, people.egyptian.token).expect(403);
      await api("get", `/hr/employees/${id}/salary-history`, outsider.token).expect(404);

      const loop = await api("put", `/hr/employees/${people.manager.employeeId}`, admin.token, { managerId: id });
      expect(loop.status).toBe(400);
    });

    it("moves the salary with a new contract and ends the previous one", async () => {
      const path = `/hr/employees/${people.saudi.employeeId}/contracts`;
      await api("post", path, admin.token, { type: "PROBATION", startDate: "2020-01-01", salary: 960000 }).expect(201);
      await api("post", path, admin.token, { type: "PERMANENT", startDate: "2020-04-01", salary: 900000 }).expect(201);
      const list = await api("get", path, people.saudi.token);
      expect(list.body.data.map((c: any) => c.status)).toEqual(["ACTIVE", "ENDED"]);
      const employee = await prisma.employee.findUniqueOrThrow({ where: { id: people.saudi.employeeId } });
      expect(employee.salary).toBe(900000);
      await api("post", path, people.saudi.token, { type: "PERMANENT", startDate: "2021-01-01", salary: 1 }).expect(403);
    });
  });

  describe("attendance", () => {
    it("takes the break out of the worked time and lets the employee resume", async () => {
      const { token, employeeId } = people.egyptian;
      const started = await api("post", "/hr/attendance/check-in", token, {});
      expect(started.status).toBe(201);
      const id = started.body.data.id;
      await prisma.attendance.update({
        where: { id },
        data: { checkIn: new Date(Date.now() - 120 * 60000) },
      });
      await api("post", "/hr/attendance/break", token, {});
      await prisma.attendance.update({
        where: { id },
        data: { breakStartedAt: new Date(Date.now() - 30 * 60000) },
      });
      const resumed = await api("post", "/hr/attendance/check-in", token, {});
      expect(resumed.status).toBe(201);
      expect(resumed.body.data.id).toBe(id);
      await api("post", "/hr/attendance/check-out", token, {}).expect(200);
      const row = await prisma.attendance.findUniqueOrThrow({ where: { id } });
      expect(row.breakMinutes).toBe(30);
      expect(row.workedMinutes).toBe(90);
      expect(await prisma.attendance.count({ where: { employeeId } })).toBe(1);
    });

    it("does not let an employee choose their own check-out or backdate a day", async () => {
      const { token, employeeId } = people.egyptian;
      const started = await api("post", "/hr/attendance/check-in", token, {});
      const id = started.body.data.id;
      const future = new Date(Date.now() + 5 * 3600000).toISOString();
      await api("put", `/hr/attendance/${id}`, token, { checkOut: future });
      const row = await prisma.attendance.findUniqueOrThrow({ where: { id } });
      if (row.checkOut) expect(row.checkOut.getTime()).toBeLessThanOrEqual(Date.now());
      const backdated = await api("post", "/hr/attendance", token, {
        employeeId,
        companyId: admin.companyId,
        date: `${day(-3)}T00:00:00.000Z`,
        checkIn: `${day(-3)}T08:00:00.000Z`,
        checkOut: `${day(-3)}T20:00:00.000Z`,
      });
      expect(backdated.status).toBe(403);
      await prisma.attendance.deleteMany({ where: { employeeId } });
    });

    it("applies a correction only after someone else approves it", async () => {
      const { token, employeeId } = people.egyptian;
      const created = await api("post", "/hr/attendance-corrections", token, {
        checkIn: `${day(-5)}T09:00:00.000Z`,
        checkOut: `${day(-5)}T17:00:00.000Z`,
        reason: "Forgot to punch",
      });
      expect(created.status).toBe(201);
      const id = created.body.data.id;
      expect(await prisma.attendance.count({ where: { employeeId } })).toBe(0);
      await api("post", `/hr/attendance-corrections/${id}/approve`, token, {}).expect(403);
      const results = await Promise.all([
        api("post", `/hr/attendance-corrections/${id}/approve`, admin.token, {}),
        api("post", `/hr/attendance-corrections/${id}/approve`, admin.token, {}),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const rows = await prisma.attendance.findMany({ where: { employeeId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ workedMinutes: 480, source: "MANUAL" });
      await prisma.attendance.deleteMany({ where: { employeeId } });
    });
  });

  describe("leave", () => {
    it("uses the country policy, blocks overlaps and returns the days on cancel", async () => {
      await api("put", "/hr/leave-entitlements/policies", admin.token, {
        leaveType: "ANNUAL",
        annualDays: 5,
        countryKey: "Saudi Arabia",
      }).expect(200);
      const { token, employeeId } = people.saudi;
      const year = new Date().getUTCFullYear() + 1;
      const body = (from: string, to: string) => ({
        employeeId,
        companyId: admin.companyId,
        type: "ANNUAL",
        startDate: `${year}-${from}T12:00:00.000Z`,
        endDate: `${year}-${to}T12:00:00.000Z`,
        reason: "Holiday",
      });
      await api("post", "/hr/leave-requests", token, body("03-01", "03-06")).expect(400);
      const pair = await Promise.all([
        api("post", "/hr/leave-requests", token, body("03-01", "03-03")),
        api("post", "/hr/leave-requests", token, body("04-01", "04-03")),
      ]);
      expect(pair.map((r) => r.status).sort()).toEqual([201, 400]);
      const ok = pair.find((r) => r.status === 201)!.body.data;
      await api("post", `/hr/leave-requests/${ok.id}/cancel`, people.egyptian.token).expect(404);
      await api("post", `/hr/leave-requests/${ok.id}/cancel`, token).expect(200);
      const balance = await prisma.employeeLeaveBalance.findFirstOrThrow({ where: { employeeId, year } });
      expect(balance).toMatchObject({ allocated: 500, used: 0, pending: 0 });
    });
  });

  describe("schedules", () => {
    it("gives every company its own office and remote defaults", async () => {
      for (const tenant of [admin, outsider]) {
        await api("post", "/hr/schedules/templates/seed", tenant.token, {});
        const rows = await prisma.scheduleTemplate.findMany({ where: { companyId: tenant.companyId } });
        expect(rows.map((r) => `${r.mode} ${r.startTime}-${r.endTime}`).sort()).toEqual([
          "OFFICE 12:00-20:00",
          "ONLINE 11:00-19:00",
        ]);
      }
    });
  });

  describe("overtime to payslip to ledger", () => {
    let requestId: string;
    let workday: string;
    let periodId: string;
    let runId: string;

    beforeAll(async () => {
      const template = await prisma.scheduleTemplate.create({
        data: {
          companyId: admin.companyId,
          name: "OT",
          mode: "OFFICE",
          startTime: "12:00",
          endTime: "20:00",
          workingDays: [0, 1, 2, 3, 4, 5, 6],
          breakMinutes: 0,
          timezone: "Asia/Riyadh",
          overtimeEnabled: true,
          createdBy: admin.userId,
        },
      });
      await api("post", "/hr/schedules/assignments", admin.token, {
        scope: "employee",
        employeeId: people.saudi.employeeId,
        templateId: template.id,
        effectiveFrom: "2020-01-01",
      }).expect(201);
    });

    it("needs a country policy, prior approval and a second person", async () => {
      const { token } = people.saudi;
      const body = { date: day(3), requestedMinutes: 120, reason: "Release night" };
      await api("post", "/hr/overtime/requests", token, body).expect(400);
      await api("patch", "/hr/overtime/policies", people.manager.token, {}).expect(403);
      await api("patch", "/hr/overtime/policies", admin.token, {
        countryKey: "KSA",
        timezone: "Asia/Riyadh",
        salaryDivisorDays: 30,
        standardDailyMinutes: 480,
        multiplierBasisPoints: 15000,
        minimumOvertimeMinutes: 30,
        maxDailyMinutes: 180,
        roundingIncrementMinutes: 15,
        isActive: true,
      }).expect(200);
      await api("post", "/hr/overtime/requests", token, { ...body, date: day(0) }).expect(400);
      const created = await api("post", "/hr/overtime/requests", token, body);
      expect(created.status).toBe(201);
      requestId = created.body.data.id;
      await api("post", "/hr/overtime/requests", token, body).expect(409);
      await api("post", `/hr/overtime/requests/${requestId}/preapprove`, token, {}).expect(403);
      await api("post", `/hr/overtime/requests/${requestId}/preapprove`, people.peer.token, {}).expect(403);
      await api("post", `/hr/overtime/requests/${requestId}/preapprove`, outsider.token, {}).expect(404);
    });

    it("can be corrected and sent again after a rejection", async () => {
      await api("post", `/hr/overtime/requests/${requestId}/reject`, people.manager.token, { comment: "Too long" }).expect(201);
      const again = await api("post", "/hr/overtime/requests", people.saudi.token, {
        date: day(3),
        requestedMinutes: 90,
        reason: "Release night, shorter",
      });
      expect(again.status).toBe(201);
      expect(again.body.data).toMatchObject({ id: requestId, status: "PENDING_PREAPPROVAL", requestedMinutes: 90 });
      await api("post", `/hr/overtime/requests/${requestId}/preapprove`, people.manager.token, {}).expect(201);
      await api("post", `/hr/overtime/requests/${requestId}/finalize`, people.manager.token, {}).expect(400);
    });

    it("pays only the time attendance proves, within the approval", async () => {
      // The workday passes: 10 hours on site against an 8-hour schedule.
      workday = "2024-05-15";
      await prisma.overtimeRequest.update({ where: { id: requestId }, data: { date: new Date(workday) } });
      await prisma.attendance.create({
        data: {
          companyId: admin.companyId,
          employeeId: people.saudi.employeeId,
          date: new Date(`${workday}T00:00:00.000Z`),
          checkIn: new Date(`${workday}T09:00:00.000Z`),
          checkOut: new Date(`${workday}T19:00:00.000Z`),
          workedMinutes: 600,
        },
      });
      await api("post", `/hr/overtime/requests/${requestId}/finalize`, people.manager.token, { minutes: 120 }).expect(400);
      const done = await api("post", `/hr/overtime/requests/${requestId}/finalize`, people.manager.token, {});
      expect(done.status).toBe(201);
      // 9,000.00 / 30 days / 8 hours * 1.5 hours * 1.5 = 84.375
      expect(done.body.data).toMatchObject({
        status: "APPROVED",
        actualMinutes: 600,
        approvedMinutes: 90,
        approvedAmountMinor: 8438,
      });
    });

    it("pays late-approved overtime in the next run, once, and per currency", async () => {
      // Attendance for every working day of June so only what the test adds is deducted.
      for (const employeeId of [people.saudi.employeeId, people.egyptian.employeeId]) {
        for (let d = 1; d <= 30; d += 1) {
          const key = `2024-06-${String(d).padStart(2, "0")}`;
          // two unpaid and one paid leave day stand in for attendance
          if (employeeId === people.saudi.employeeId && (d === 3 || d === 4 || d === 5)) continue;
          await prisma.attendance.create({
            data: {
              companyId: admin.companyId,
              employeeId,
              date: new Date(`${key}T00:00:00.000Z`),
              checkIn: new Date(`${key}T09:00:00.000Z`),
              checkOut: new Date(`${key}T17:00:00.000Z`),
              workedMinutes: 480,
            },
          });
        }
      }
      for (const [type, from, to] of [["UNPAID", "03", "04"], ["SICK", "05", "05"]] as const) {
        await prisma.leaveRequest.create({
          data: {
            companyId: admin.companyId,
            employeeId: people.saudi.employeeId,
            type,
            startDate: new Date(`2024-06-${from}`),
            endDate: new Date(`2024-06-${to}`),
            reason: "e2e",
            status: "APPROVED",
          },
        });
      }
      for (const [code, countryKey, percentBasisPoints] of [["GOSI", "SA", 975], ["NOSI", "Egypt", 1100]] as const) {
        await api("post", "/payroll/salary-components", admin.token, {
          code,
          name: code,
          kind: "DEDUCTION",
          type: "PERCENT_OF_BASIC",
          percentBasisPoints,
          countryKey,
        }).expect(201);
      }
      const period = await api("post", "/payroll/periods", admin.token, {
        name: "2024-06",
        startDate: "2024-06-01",
        endDate: "2024-06-30",
      });
      periodId = period.body.data.id;
      const both = await Promise.all(
        ["A", "B"].map((code) => api("post", "/payroll/runs", admin.token, { periodId, code: `SA-${code}` })),
      );
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      const run = both.find((r) => r.status === 201)!.body.data;
      runId = run.id;
      expect(run.otherCurrencyEmployees.map((e: any) => e.currency)).toEqual(["EGP"]);

      const slips = await prisma.payrollPayslip.findMany({ where: { runId } });
      expect(slips).toHaveLength(1);
      // 9,000.00 + overtime 84.38 - 9.75% (877.50) - two unpaid days (600.00)
      expect(slips[0]).toMatchObject({
        employeeId: people.saudi.employeeId,
        currency: "SAR",
        basicSalary: 900000,
        overtimeAmount: 8438,
        overtimeRequestIds: [requestId],
        grossTotal: 908438,
        deductionsTotal: 87750 + 60000,
        netTotal: 908438 - 147750,
      });
      const linked = await prisma.overtimeRequest.findUniqueOrThrow({ where: { id: requestId } });
      expect(linked.payrollRunId).toBe(runId);

      const eg = await api("post", "/payroll/runs", admin.token, { periodId, code: "EG", currency: "EGP" });
      expect(eg.status).toBe(201);
      const egSlip = await prisma.payrollPayslip.findFirstOrThrow({ where: { runId: eg.body.data.id } });
      expect(egSlip).toMatchObject({ currency: "EGP", overtimeAmount: 0, netTotal: 3000000 - 330000 });
      await api("post", `/payroll/runs/${eg.body.data.id}/approve`, admin.token).expect(200);
      const noRate = await api("post", `/payroll/runs/${eg.body.data.id}/post`, admin.token, {});
      expect(noRate.status).toBe(400);
      await api("post", `/payroll/runs/${eg.body.data.id}/cancel`, admin.token).expect(200);
    });

    it("frees the overtime when the run is cancelled and picks it up again", async () => {
      await api("post", `/payroll/runs/${runId}/cancel`, admin.token).expect(200);
      const freed = await prisma.overtimeRequest.findUniqueOrThrow({ where: { id: requestId } });
      expect(freed.payrollRunId).toBeNull();
      const again = await api("post", "/payroll/runs", admin.token, { periodId, code: "SA-2" });
      expect(again.status).toBe(201);
      runId = again.body.data.id;
      expect(again.body.data.grossTotal).toBe(908438);
      await api("post", "/payroll/runs", admin.token, {
        periodId,
        code: "manual",
        overtimeByEmployeeId: { x: 1 },
      }).expect(400);
    });

    it("publishes the payslip to its owner only after posting, and to nobody else", async () => {
      const before = await api("get", "/payroll/payslips/mine", people.saudi.token);
      expect(before.body.data).toHaveLength(0);
      await api("post", `/payroll/runs/${runId}/post`, admin.token, {}).expect(409);
      await api("post", `/payroll/periods/${periodId}/close`, admin.token).expect(409);
      await api("post", `/payroll/runs/${runId}/approve`, people.saudi.token).expect(403);
      await api("post", `/payroll/runs/${runId}/approve`, admin.token).expect(200);
      const approvedButUnposted = await api("get", "/payroll/payslips/mine", people.saudi.token);
      expect(approvedButUnposted.body.data).toHaveLength(0);
      await api("post", `/payroll/runs/${runId}/post`, admin.token, {}).expect(200);
      const after = await api("get", "/payroll/payslips/mine", people.saudi.token);
      expect(after.body.data).toHaveLength(1);
      expect(after.body.data[0].run.status).toBe("POSTED");
      const others = await api("get", "/payroll/payslips/mine", people.egyptian.token);
      expect(others.body.data).toHaveLength(0);
    });

    it("posts and pays exactly once under concurrency, and the ledger balances", async () => {
      const net = 908438 - 147750;
      const posts = await Promise.all(
        [1, 2, 3].map(() => api("post", `/payroll/runs/${runId}/post`, admin.token, {})),
      );
      expect(posts.some((r) => r.status === 200)).toBe(true);
      expect(posts.every((r) => [200, 409].includes(r.status))).toBe(true);
      expect(await prisma.journalEntry.count({ where: { companyId: admin.companyId, sourceType: "PayrollRun" } })).toBe(1);

      const pays = await Promise.all(
        [1, 2, 3].map(() => api("post", `/payroll/runs/${runId}/pay`, admin.token, { reference: "TRF-1" })),
      );
      expect(pays.some((r) => r.status === 200)).toBe(true);
      expect(await prisma.journalEntry.count({ where: { companyId: admin.companyId, sourceType: "PayrollPayment" } })).toBe(1);

      const entries = await prisma.journalEntry.findMany({
        where: { companyId: admin.companyId },
        include: { items: true },
      });
      for (const entry of entries) {
        const debit = entry.items.reduce((sum, item) => sum + item.debit, 0);
        const credit = entry.items.reduce((sum, item) => sum + item.credit, 0);
        expect(debit).toBe(credit);
        expect(debit).toBe(net);
      }
      const accounts = await prisma.account.findMany({ where: { companyId: admin.companyId } });
      const balance = (code: string) => accounts.find((a) => a.code === code)!.currentBalance;
      expect({ expense: balance("5101"), payable: balance("2200"), bank: balance("1120") }).toEqual({
        expense: net,
        payable: 0,
        bank: -net,
      });
      await api("post", `/payroll/runs/${runId}/cancel`, admin.token).expect(400);
      await api("post", `/payroll/periods/${periodId}/close`, admin.token).expect(200);
    });
  });

  describe("new employee to first payslip", () => {
    it("runs the hired employee through salary, schedule, attendance, overtime, payroll, payment and private payslip publication", async () => {
      const email = `e2e-hrms-lifecycle-${suffix}@darrow.test`;
      const hired = await api("post", "/hr/employees", admin.token, {
        companyId: admin.companyId,
        email,
        firstName: "Lifecycle",
        lastName: "Employee",
        jobTitle: "Product designer",
        employmentStatus: "ACTIVE",
        joiningDate: "2020-01-01",
        department: "E2E Product",
        managerId: people.manager.employeeId,
        country: "US",
        currency: "USD",
        salary: 500000,
      });
      expect(hired.status).toBe(201);
      const employeeId = hired.body.data.id as string;
      const employeeUserId = hired.body.data.userId as string;
      people.lifecycle = { userId: employeeUserId, employeeId, token: "" };
      expect(hired.body.data.employeeNumber).toMatch(/^[A-Z0-9]+-\d+$/);

      const employeeRow = await prisma.employee.findUniqueOrThrow({
        where: { id: employeeId },
        include: { salaryHistory: true, department: true },
      });
      expect(employeeRow).toMatchObject({
        salary: 500000,
        currency: "USD",
        country: "US",
        managerId: people.manager.employeeId,
        department: { name: "E2E Product" },
      });
      expect(employeeRow.salaryHistory).toHaveLength(1);
      expect(employeeRow.salaryHistory[0]).toMatchObject({ previousSalary: null, newSalary: 500000, currency: "USD" });

      await api("post", "/auth/reset-password", admin.token, {
        token: hired.body.data.setupToken,
        newPassword: PASSWORD,
      }).expect(200);
      const employeeToken = await login(app, email);
      people.lifecycle.token = employeeToken;
      const authenticatedEmployee = await api("get", "/auth/me", employeeToken);
      expect(authenticatedEmployee.body.data).toMatchObject({ userId: employeeUserId, companyId: admin.companyId });

      const template = await api("post", "/hr/schedules/templates", admin.token, {
        name: `Lifecycle ${suffix}`,
        mode: "OFFICE",
        startTime: "09:00",
        endTime: "17:00",
        workingDays: [0, 1, 2, 3, 4, 5, 6],
        requiredDailyMinutes: 480,
        timezone: "UTC",
        overtimeEnabled: true,
        overtimeAfterWorkMinutes: 480,
        isActive: true,
      });
      expect(template.status).toBe(201);
      await api("post", "/hr/schedules/assignments", admin.token, {
        scope: "employee",
        employeeId,
        templateId: template.body.data.id,
        effectiveFrom: "2020-01-01",
      }).expect(201);

      await api("patch", "/hr/overtime/policies", admin.token, {
        countryKey: "US",
        timezone: "UTC",
        salaryDivisorDays: 30,
        standardDailyMinutes: 480,
        multiplierBasisPoints: 15000,
        minimumOvertimeMinutes: 30,
        maxDailyMinutes: 180,
        roundingIncrementMinutes: 15,
        isActive: true,
      }).expect(200);
      const overtimeDate = day(3);
      const overtime = await api("post", "/hr/overtime/requests", employeeToken, {
        date: overtimeDate,
        requestedMinutes: 120,
        reason: "Release support after scheduled hours",
      });
      if (overtime.status !== 201) throw new Error(`Overtime request failed: ${JSON.stringify(overtime.body)}`);
      expect(overtime.body.data.status).toBe("PENDING_PREAPPROVAL");
      const overtimeId = overtime.body.data.id as string;
      await api("post", `/hr/overtime/requests/${overtimeId}/preapprove`, people.manager.token, { minutes: 120 }).expect(201);

      // Move the approved request to a completed test workday to model time
      // passing without weakening the production rule that requests are filed
      // before work and reconciled only after the workday.
      const workday = "2024-05-15";
      await prisma.overtimeRequest.update({ where: { id: overtimeId }, data: { date: new Date(workday) } });
      for (let d = 1; d <= 31; d += 1) {
        const date = `2024-05-${String(d).padStart(2, "0")}`;
        const endHour = d === 15 ? "19" : "17";
        const attendance = await api("post", "/hr/attendance", admin.token, {
          companyId: admin.companyId,
          employeeId,
          date: `${date}T00:00:00.000Z`,
          checkIn: `${date}T09:00:00.000Z`,
          checkOut: `${date}T${endHour}:00:00.000Z`,
        });
        expect(attendance.status).toBe(201);
      }
      const verifiedAttendance = await prisma.attendance.findMany({
        where: { companyId: admin.companyId, employeeId, date: { gte: new Date("2024-05-01"), lte: new Date("2024-05-31") } },
      });
      expect(verifiedAttendance).toHaveLength(31);

      const dailyHire = await api("post", "/hr/employees", admin.token, {
        companyId: admin.companyId,
        email: `e2e-hrms-daily-${suffix}@darrow.test`,
        firstName: "Daily",
        lastName: "Employee",
        jobTitle: "Daily operator",
        employmentStatus: "ACTIVE",
        joiningDate: "2020-01-01",
        country: "US",
        currency: "USD",
        salary: 25000,
        salaryBasis: "DAILY",
        paymentMethod: "CASH",
      });
      expect(dailyHire.status).toBe(201);
      const dailyEmployeeId = dailyHire.body.data.id as string;
      await api("post", "/auth/reset-password", admin.token, { token: dailyHire.body.data.setupToken, newPassword: PASSWORD }).expect(200);
      people.daily = { userId: dailyHire.body.data.userId, employeeId: dailyEmployeeId, token: await login(app, `e2e-hrms-daily-${suffix}@darrow.test`) };
      await api("post", "/hr/schedules/assignments", admin.token, {
        scope: "employee",
        employeeId: dailyEmployeeId,
        templateId: template.body.data.id,
        effectiveFrom: "2020-01-01",
      }).expect(201);

      const hourlyHire = await api("post", "/hr/employees", admin.token, {
        companyId: admin.companyId,
        email: `e2e-hrms-hourly-${suffix}@darrow.test`,
        firstName: "Hourly",
        lastName: "Employee",
        jobTitle: "Hourly operator",
        employmentStatus: "ACTIVE",
        joiningDate: "2020-01-01",
        country: "US",
        currency: "USD",
        salary: 20000,
        salaryBasis: "HOURLY",
        paymentMethod: "BANK_TRANSFER",
        managerId: people.manager.employeeId,
      });
      expect(hourlyHire.status).toBe(201);
      const hourlyEmployeeId = hourlyHire.body.data.id as string;
      await api("post", "/auth/reset-password", admin.token, { token: hourlyHire.body.data.setupToken, newPassword: PASSWORD }).expect(200);
      people.hourly = { userId: hourlyHire.body.data.userId, employeeId: hourlyEmployeeId, token: await login(app, `e2e-hrms-hourly-${suffix}@darrow.test`) };
      await api("post", "/hr/schedules/assignments", admin.token, {
        scope: "employee",
        employeeId: hourlyEmployeeId,
        templateId: template.body.data.id,
        effectiveFrom: "2020-01-01",
      }).expect(201);
      const hourlyOvertimeRequest = await api("post", "/hr/overtime/requests", people.hourly.token, {
        date: day(4),
        requestedMinutes: 120,
        reason: "Hourly operator release support",
      });
      expect(hourlyOvertimeRequest.status).toBe(201);
      const hourlyOvertimeId = hourlyOvertimeRequest.body.data.id as string;
      await api("post", `/hr/overtime/requests/${hourlyOvertimeId}/preapprove`, people.manager.token, { minutes: 120 }).expect(201);
      await prisma.overtimeRequest.update({ where: { id: hourlyOvertimeId }, data: { date: new Date("2024-05-15") } });

      for (const basisEmployeeId of [dailyEmployeeId, hourlyEmployeeId]) {
        for (let d = 1; d <= 31; d += 1) {
          const date = `2024-05-${String(d).padStart(2, "0")}`;
          const endHour = d === 15 ? "19" : "17";
          await api("post", "/hr/attendance", admin.token, {
            companyId: admin.companyId,
            employeeId: basisEmployeeId,
            date: `${date}T00:00:00.000Z`,
            checkIn: `${date}T09:00:00.000Z`,
            checkOut: `${date}T${endHour}:00:00.000Z`,
          }).expect(201);
        }
      }
      const finalizedOvertime = await api("post", `/hr/overtime/requests/${overtimeId}/finalize`, people.manager.token, {});
      expect(finalizedOvertime.status).toBe(201);
      expect(finalizedOvertime.body.data).toMatchObject({ status: "APPROVED", actualMinutes: 600, approvedMinutes: 120, approvedAmountMinor: 6250 });
      const finalizedHourlyOvertime = await api("post", `/hr/overtime/requests/${hourlyOvertimeId}/finalize`, people.manager.token, {});
      expect(finalizedHourlyOvertime.status).toBe(201);
      expect(finalizedHourlyOvertime.body.data).toMatchObject({ status: "APPROVED", approvedMinutes: 120, approvedAmountMinor: 60000 });

      await api("post", "/payroll/salary-components", admin.token, {
        code: `LIFE-ALLOW-${suffix}`,
        name: "Lifecycle allowance",
        kind: "EARNING",
        type: "FIXED",
        amountMinor: 20000,
        countryKey: "US",
      }).expect(201);
      await api("post", "/payroll/salary-components", admin.token, {
        code: `LIFE-DED-${suffix}`,
        name: "Lifecycle deduction",
        kind: "DEDUCTION",
        type: "FIXED",
        amountMinor: 5000,
        countryKey: "US",
      }).expect(201);
      const period = await api("post", "/payroll/periods", admin.token, {
        name: `Lifecycle ${suffix}`,
        startDate: "2024-05-01",
        endDate: "2024-05-31",
      });
      expect(period.status).toBe(201);
      const generated = await api("post", "/payroll/runs", admin.token, {
        periodId: period.body.data.id,
        code: `LIFECYCLE-${suffix}`,
        currency: "USD",
      });
      expect(generated.status).toBe(201);
      const runId = generated.body.data.id as string;
      const slip = await prisma.payrollPayslip.findFirstOrThrow({ where: { runId, employeeId } });
      expect(slip).toMatchObject({
        basicSalary: 500000,
        allowancesTotal: 20000,
        overtimeAmount: 6250,
        grossTotal: 526250,
        deductionsTotal: 5000,
        netTotal: 521250,
      });
      expect(slip.overtimeRequestIds).toContain(overtimeId);
      const dailySlip = await prisma.payrollPayslip.findFirstOrThrow({ where: { runId, employeeId: dailyEmployeeId } });
      expect(dailySlip).toMatchObject({ salaryBasis: "DAILY", paymentMethod: "CASH", basicSalary: 775000, allowancesTotal: 20000, grossTotal: 795000, deductionsTotal: 5000, netTotal: 790000 });
      const hourlySlip = await prisma.payrollPayslip.findFirstOrThrow({ where: { runId, employeeId: hourlyEmployeeId } });
      expect(hourlySlip).toMatchObject({ salaryBasis: "HOURLY", paymentMethod: "BANK_TRANSFER", basicSalary: 4960000, overtimeAmount: 60000, allowancesTotal: 20000, grossTotal: 5040000, deductionsTotal: 5000, netTotal: 5035000 });
      expect(generated.body.data.employeeCount).toBe(3);

      expect((await api("get", "/payroll/payslips/mine", employeeToken)).body.data).toHaveLength(0);
      await api("post", `/payroll/runs/${runId}/approve`, admin.token).expect(200);
      expect((await api("get", "/payroll/payslips/mine", employeeToken)).body.data).toHaveLength(0);
      await api("post", `/payroll/runs/${runId}/post`, admin.token, { exchangeRate: 1 }).expect(200);
      await api("post", `/payroll/runs/${runId}/pay`, admin.token, { reference: `LIFE-PAY-${suffix}` }).expect(200);

      const published = await api("get", "/payroll/payslips/mine", employeeToken);
      expect(published.status).toBe(200);
      expect(published.body.data).toHaveLength(1);
      expect(published.body.data[0]).toMatchObject({
        employeeId,
        basicSalary: 500000,
        allowancesTotal: 20000,
        overtimeAmount: 6250,
        deductionsTotal: 5000,
        netTotal: 521250,
        run: { status: "POSTED", paidAt: expect.any(String) },
      });
      expect((await api("get", "/payroll/payslips/mine", people.daily.token)).body.data).toMatchObject([
        expect.objectContaining({ employeeId: dailyEmployeeId, salaryBasis: "DAILY", basicSalary: 775000, grossTotal: 795000, deductionsTotal: 5000, netTotal: 790000 }),
      ]);
      expect((await api("get", "/payroll/payslips/mine", people.hourly.token)).body.data).toMatchObject([
        expect.objectContaining({ employeeId: hourlyEmployeeId, salaryBasis: "HOURLY", basicSalary: 4960000, overtimeAmount: 60000, grossTotal: 5040000, deductionsTotal: 5000, netTotal: 5035000 }),
      ]);
      expect((await api("get", "/payroll/payslips/mine", people.manager.token)).body.data).toHaveLength(0);
      expect(await prisma.journalEntry.count({ where: { companyId: admin.companyId, sourceType: "PayrollRun", sourceId: runId } })).toBe(1);
      expect(await prisma.journalEntry.count({ where: { companyId: admin.companyId, sourceType: "PayrollPayment", sourceId: runId } })).toBe(1);
    });
  });

  describe("lateness", () => {
    let policyId = "";
    const month = "2024-07";
    const evaluate = (employeeId?: string) =>
      api("post", `/hr/lateness/evaluate/${month}${employeeId ? `?employeeId=${employeeId}` : ""}`, admin.token);
    const casesOf = (employeeId: string) =>
      prisma.deductionCase.findMany({ where: { employeeId, periodKey: month }, orderBy: { createdAt: "asc" } });

    it("proposes a case from the month's attendance and recalculates it until decided", async () => {
      for (const employeeId of [people.saudi.employeeId, people.egyptian.employeeId]) {
        for (let d = 1; d <= 31; d += 1) {
          const key = `2024-07-${String(d).padStart(2, "0")}`;
          await prisma.attendance.create({
            data: {
              companyId: admin.companyId,
              employeeId,
              date: new Date(`${key}T00:00:00.000Z`),
              checkIn: new Date(`${key}T09:00:00.000Z`),
              checkOut: new Date(`${key}T17:00:00.000Z`),
              workedMinutes: 480,
              lateMinutes: d <= 5 ? 100 : 0,
            },
          });
        }
      }
      expect((await evaluate()).status).toBe(400);
      const policy = await api("post", "/hr/lateness/policies", admin.token, {
        name: "Late month",
        effectiveFrom: "2024-01-01",
        thresholdMode: "CUMULATIVE",
        hoursPerDeductionDay: 8,
        workingDaysPerMonth: 22,
        legalBasis: "Company policy 1",
        thresholds: [
          { id: "warn", afterMinutes: 60, automatic: false, action: { kind: "REVIEW" } },
          { id: "cut", afterMinutes: 480, automatic: true, action: { kind: "PROPOSE_DEDUCTION", basis: "CALENDAR_30" } },
        ],
      });
      expect(policy.body).toMatchObject({ data: { id: expect.any(String) } });
      policyId = policy.body.data.id;

      await api("post", `/hr/lateness/evaluate/${month}`, people.egyptian.token).expect(403);
      expect((await evaluate(people.egyptian.employeeId)).body.data.createdCaseIds).toHaveLength(2);
      const cut = (await casesOf(people.egyptian.employeeId)).find((c) => c.thresholdId === "cut")!;
      // 500 minutes at 8 hours a day = 1.04 days of 30,000.00 / 30
      expect(cut).toMatchObject({ status: "PROPOSED", deductionDays: 1.04, amount: 104000, currency: "EGP" });

      const late = await prisma.attendance.findFirstOrThrow({
        where: { employeeId: people.egyptian.employeeId, lateMinutes: 100 },
      });
      await prisma.attendance.update({ where: { id: late.id }, data: { lateMinutes: 0 } });
      expect((await evaluate(people.egyptian.employeeId)).body.data.withdrawnCaseIds).toEqual([cut.id]);
      await prisma.attendance.update({ where: { id: late.id }, data: { lateMinutes: 100 } });
      await evaluate(people.egyptian.employeeId);

      const report = await api("get", `/hr/lateness/report/${month}`, admin.token);
      const row = report.body.data.find((r: any) => r.employeeId === people.egyptian.employeeId);
      expect(row).toMatchObject({ totalMinutes: 500, lateDays: 5, department: "Studio" });
      expect(row.cases).toHaveLength(2);
    });

    it("charges a month of lateness once, by case or by payroll, never both", async () => {
      const cut = (await casesOf(people.egyptian.employeeId)).find((c) => c.thresholdId === "cut")!;
      const path = `/hr/lateness/cases/${cut.id}/transition`;
      const decided = await Promise.all([1, 2].map(() => api("post", path, admin.token, { action: "approve" })));
      expect(decided.filter((r) => r.status === 201)).toHaveLength(1);

      const period = await api("post", "/payroll/periods", admin.token, {
        name: month,
        startDate: "2024-07-01",
        endDate: "2024-07-31",
      });
      const run = async (currency: string) => {
        const res = await api("post", "/payroll/runs", admin.token, {
          periodId: period.body.data.id,
          code: `L-${currency}`,
          currency,
        });
        expect(res.status).toBe(201);
        return prisma.payrollPayslip.findFirstOrThrow({ where: { runId: res.body.data.id } });
      };
      const egp = await run("EGP");
      expect(egp.deductionCaseIds).toEqual([cut.id]);
      expect((egp.lines as any[]).map((l) => l.code)).not.toContain("LATENESS");
      expect(egp.deductionsTotal).toBe(330000 + 104000);
      await api("post", path, admin.token, { action: "reject", note: "changed my mind" }).expect(409);

      const sar = await run("SAR");
      expect((sar.lines as any[]).map((l) => l.code)).toContain("LATENESS");
      const again = await evaluate();
      expect(again.body.data.alreadyDeductedEmployeeIds).toEqual([people.saudi.employeeId]);
      expect((await casesOf(people.saudi.employeeId)).map((c) => c.thresholdId)).toEqual(["warn"]);
      await api("delete", `/hr/lateness/policies/${policyId}`, admin.token).expect(409);
    });
  });

  describe("skills-based assignment", () => {
    it("ranks by skill and lets a manager override the suggestion", async () => {
      const res = await api("get", "/tasks/assignee-suggestions?skills=react,sql", admin.token);
      expect(res.status).toBe(200);
      expect(res.body.data.suggestions[0]).toMatchObject({
        userId: people.saudi.userId,
        missingSkills: [],
        averageLevel: 65,
      });
      const task = await api("post", "/tasks", admin.token, {
        title: "Build it",
        requiredSkills: ["React", "react", " SQL "],
        assigneeId: people.saudi.userId,
      });
      expect(task.status).toBe(201);
      expect(task.body.data.requiredSkills).toEqual(["React", "SQL"]);
      const moved = await api("patch", `/tasks/${task.body.data.id}`, admin.token, { assigneeId: people.egyptian.userId });
      expect(moved.body.data.assigneeId).toBe(people.egyptian.userId);
      const leak = await api("get", "/tasks/assignee-suggestions?skills=react", outsider.token);
      expect(leak.body.data?.suggestions ?? []).toEqual([]);
    });
  });
});
