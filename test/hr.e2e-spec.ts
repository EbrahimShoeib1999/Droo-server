import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { assertSafeToWrite } from "../src/common/db-safety.js";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("HR Module (e2e) — Employees, Attendance, Leave Requests", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);

  // Tenant A users
  const emailA1 = `hr-e2e-a1-${suffix}@darrow.test`;
  const emailA2 = `hr-e2e-a2-${suffix}@darrow.test`;
  const password = "HrE2E123!";
  let tokenA1: string;
  let tokenA2: string;
  let userIdA1: string;
  let userIdA2: string;
  let companyIdA: string;
  let branchIdA: string;
  let departmentIdA: string;
  let employeeIdA1: string;
  let employeeIdA2: string;

  // Tenant B users (for isolation testing)
  const emailB1 = `hr-e2e-b1-${suffix}@darrow.test`;
  let tokenB1: string;
  let userIdB1: string;
  let companyIdB: string;
  let employeeIdB1: string;

  async function registerAndLogin(email: string, companyName?: string) {
    const regRes = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({ email, password, name: "HR Test User", companyName: companyName || `Test Company ${suffix}` });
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

  async function createUserWithRole(email: string, companyId: string, role: string) {
    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: {
        id: uuidv4(),
        email,
        passwordHash: hashedPassword,
        name: "HR Test User",
      },
    });

    await prisma.companyMembership.create({
      data: {
        userId: user.id,
        companyId,
        role: role as any,
      },
    });

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password });
    expect(loginRes.status).toBe(200);
    return {
      token: loginRes.body.data.accessToken,
      userId: user.id,
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    await assertSafeToWrite(async () => {
      const rows = await prisma.$queryRawUnsafe("SELECT current_database() AS db");
      return (rows as any)[0].db;
    });

    // Create Tenant A - first user creates the company (will have ADMIN role by default in seed? No, EMPLOYEE)
    // We'll update their role to ADMIN after creation
    const a1 = await registerAndLogin(emailA1, `Tenant A ${suffix}`);
    tokenA1 = a1.token;
    userIdA1 = a1.userId;
    companyIdA = a1.companyId;

    // Update userA1's membership role to ADMIN so they have people.manage_employees etc.
    await prisma.companyMembership.update({
      where: { userId: userIdA1 },
      data: { role: "ADMIN" },
    });
    // Re-login to get fresh token with updated permissions
    const a1Relogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: emailA1, password });
    tokenA1 = a1Relogin.body.data.accessToken;

    // Create Tenant A second user directly in DB with ADMIN role membership to companyIdA
    const a2 = await createUserWithRole(emailA2, companyIdA, "ADMIN");
    tokenA2 = a2.token;
    userIdA2 = a2.userId;

    // Create Tenant B user
    const b1 = await registerAndLogin(emailB1, `Tenant B ${suffix}`);
    tokenB1 = b1.token;
    userIdB1 = b1.userId;
    companyIdB = b1.companyId;

    // Update userB1 to ADMIN for their own company
    await prisma.companyMembership.update({
      where: { userId: userIdB1 },
      data: { role: "ADMIN" },
    });

    // Create branch and department for Tenant A
    const branch = await prisma.branch.create({
      data: {
        id: uuidv4(),
        companyId: companyIdA,
        name: "Main Branch",
      },
    });
    branchIdA = branch.id;

    const department = await prisma.department.create({
      data: {
        id: uuidv4(),
        companyId: companyIdA,
        branchId: branchIdA,
        name: "Engineering",
      },
    });
    departmentIdA = department.id;

    // Create employees for Tenant A
    const empA1 = await prisma.employee.create({
      data: {
        userId: userIdA1,
        companyId: companyIdA,
        branchId: branchIdA,
        departmentId: departmentIdA,
        employeeNumber: `EMP-A1-${suffix}`,
        jobTitle: "Software Engineer",
        jobTitleAr: "مهندس برمجيات",
        joiningDate: new Date(),
        salary: 1500000, // 15000.00 SAR in minor units
        currency: "SAR",
      },
    });
    employeeIdA1 = empA1.id;

    const empA2 = await prisma.employee.create({
      data: {
        userId: userIdA2,
        companyId: companyIdA,
        branchId: branchIdA,
        departmentId: departmentIdA,
        employeeNumber: `EMP-A2-${suffix}`,
        jobTitle: "QA Engineer",
        jobTitleAr: "مهندس جودة",
        joiningDate: new Date(),
        salary: 1200000,
        currency: "SAR",
      },
    });
    employeeIdA2 = empA2.id;

    // Create employee for Tenant B
    const empB1 = await prisma.employee.create({
      data: {
        userId: userIdB1,
        companyId: companyIdB,
        employeeNumber: `EMP-B1-${suffix}`,
        jobTitle: "Manager",
        jobTitleAr: "مدير",
        joiningDate: new Date(),
        salary: 2000000,
        currency: "SAR",
      },
    });
    employeeIdB1 = empB1.id;
  });

  afterAll(async () => {
    // Cleanup test data
    if (companyIdA && companyIdB) {
      await prisma.leaveRequest.deleteMany({ where: { companyId: { in: [companyIdA, companyIdB] } } });
      await prisma.attendance.deleteMany({ where: { companyId: { in: [companyIdA, companyIdB] } } });
      await prisma.employee.deleteMany({ where: { companyId: { in: [companyIdA, companyIdB] } } });
      await prisma.department.deleteMany({ where: { companyId: { in: [companyIdA, companyIdB] } } });
      await prisma.branch.deleteMany({ where: { companyId: { in: [companyIdA, companyIdB] } } });
      await prisma.companyMembership.deleteMany({ where: { userId: { in: [userIdA1, userIdA2, userIdB1] } } });
      await prisma.user.deleteMany({ where: { id: { in: [userIdA1, userIdA2, userIdB1] } } });
      await prisma.company.deleteMany({ where: { id: { in: [companyIdA, companyIdB] } } });
    }
    await app.close();
  });

  // ============================================================
  // AUTHENTICATION & TENANT ISOLATION
  // ============================================================

  describe("Authentication", () => {
    it("rejects unauthenticated requests to /hr/employees", async () => {
      const res = await request(app.getHttpServer()).get("/api/v1/hr/employees");
      expect(res.status).toBe(401);
    });

    it("rejects unauthenticated requests to /hr/attendance", async () => {
      const res = await request(app.getHttpServer()).get("/api/v1/hr/attendance");
      expect(res.status).toBe(401);
    });

    it("rejects unauthenticated requests to /hr/leave-requests", async () => {
      const res = await request(app.getHttpServer()).get("/api/v1/hr/leave-requests");
      expect(res.status).toBe(401);
    });

    it("accepts authenticated requests", async () => {
      const membership = await prisma.companyMembership.findUnique({
        where: { userId: userIdA1 },
        include: { company: true },
      });

      const subscription = await prisma.subscription.findUnique({ where: { companyId: companyIdA }, include: { plan: { include: { entitlements: true } } } });
      const companyModules = await prisma.companyModule.findMany({ where: { companyId: companyIdA } });

      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
    });
  });

  describe("Tenant Isolation", () => {
    it("tenant A cannot read tenant B employees", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const employees = res.body.data;
      expect(employees.some((e: any) => e.id === employeeIdB1)).toBe(false);
    });

    it("tenant A cannot read tenant B attendance", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const attendance = res.body.data;
      expect(attendance.some((a: any) => a.companyId === companyIdB)).toBe(false);
    });

    it("tenant A cannot read tenant B leave requests", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const requests = res.body.data;
      expect(requests.some((r: any) => r.companyId === companyIdB)).toBe(false);
    });

    it("tenant A cannot create employee in tenant B", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          userId: userIdB1, // Tenant B user
          companyId: companyIdB, // Tenant B company
          employeeNumber: `EMP-CROSS-${suffix}`,
          jobTitle: "Hacker",
        });
      expect(res.status).toBe(403);
    });

    it("tenant A cannot access tenant B employee by ID", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/employees/${employeeIdB1}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(404); // Not found because companyId filter
    });
  });

  // ============================================================
  // EMPLOYEES
  // ============================================================

  describe("Employees CRUD", () => {
    let createdEmployeeId: string;
    const newEmployeeNumber = `EMP-NEW-${suffix}`;

    it("creates an employee (people.manage_employees permission required)", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          userId: userIdA1, // This will fail - userId already has employee
          companyId: companyIdA,
          branchId: branchIdA,
          departmentId: departmentIdA,
          employeeNumber: newEmployeeNumber,
          jobTitle: "New Hire",
          jobTitleAr: "موظف جديد",
        });
      // The user already has an employee record, so this is a conflict.
      expect(res.status).toBe(409);
    });

    it("creates an employee with a new user", async () => {
      // Create a new user directly in DB
      const newUserEmail = `hr-new-${suffix}@darrow.test`;
      const hashedPassword = await bcrypt.hash(password, 12);
      const newUser = await prisma.user.create({
        data: {
          id: uuidv4(),
          email: newUserEmail,
          passwordHash: hashedPassword,
          name: "New Employee",
        },
      });

      await prisma.companyMembership.create({
        data: { userId: newUser.id, companyId: companyIdA, role: "EMPLOYEE" },
      });

      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          userId: newUser.id,
          companyId: companyIdA,
          branchId: branchIdA,
          departmentId: departmentIdA,
          employeeNumber: newEmployeeNumber,
          jobTitle: "New Hire",
          jobTitleAr: "موظف جديد",
        });
      expect(res.status).toBe(201);
      expect(res.body.data.employeeNumber).toBe(newEmployeeNumber);
      expect(res.body.data.jobTitle).toBe("New Hire");
      expect(res.body.data.jobTitleAr).toBe("موظف جديد");
      expect(res.body.data.companyId).toBe(companyIdA);
      expect(res.body.data.branchId).toBe(branchIdA);
      expect(res.body.data.departmentId).toBe(departmentIdA);
      createdEmployeeId = res.body.data.id;

      // Verify in database
      const persisted = await prisma.employee.findUnique({ where: { id: createdEmployeeId } });
      expect(persisted).not.toBeNull();
      expect(persisted?.employeeNumber).toBe(newEmployeeNumber);
    });

    it("lists employees", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(3); // A1, A2, new
      const emp = res.body.data.find((e: any) => e.id === createdEmployeeId);
      expect(emp).toBeDefined();
      expect(emp.employeeNumber).toBe(newEmployeeNumber);
    });

    it("gets employee by ID", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/employees/${createdEmployeeId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(createdEmployeeId);
      expect(res.body.data.employeeNumber).toBe(newEmployeeNumber);
      expect(res.body.data.user).toBeDefined();
      expect(res.body.data.company).toBeDefined();
      expect(res.body.data.branch).toBeDefined();
      expect(res.body.data.department).toBeDefined();
    });

    it("updates employee (people.manage_employees permission)", async () => {
      const res = await request(app.getHttpServer())
        .put(`/api/v1/hr/employees/${createdEmployeeId}`)
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          jobTitle: "Senior Engineer",
          jobTitleAr: "مهندس أول",
          salary: 1800000,
        });
      expect(res.status).toBe(200);
      expect(res.body.data.jobTitle).toBe("Senior Engineer");
      expect(res.body.data.jobTitleAr).toBe("مهندس أول");
      expect(res.body.data.salary).toBe(1800000);

      // Verify in database
      const persisted = await prisma.employee.findUnique({ where: { id: createdEmployeeId } });
      expect(persisted?.jobTitle).toBe("Senior Engineer");
      expect(persisted?.salary).toBe(1800000);
    });

    it("soft deletes employee", async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/hr/employees/${createdEmployeeId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      expect(res.body.data.removed).toBe(true);

      // Verify soft delete in database
      const persisted = await prisma.employee.findUnique({ where: { id: createdEmployeeId } });
      expect(persisted?.deletedAt).not.toBeNull();

      // Verify not returned in list
      const listRes = await request(app.getHttpServer())
        .get("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(listRes.body.data.find((e: any) => e.id === createdEmployeeId)).toBeUndefined();
    });

    it("rejects duplicate employee number", async () => {
      const newUserEmail = `hr-dup-${suffix}@darrow.test`;
      const hashedPassword = await bcrypt.hash(password, 12);
      const newUser = await prisma.user.create({
        data: {
          id: uuidv4(),
          email: newUserEmail,
          passwordHash: hashedPassword,
          name: "Dup Employee",
        },
      });
      await prisma.companyMembership.create({
        data: { userId: newUser.id, companyId: companyIdA, role: "EMPLOYEE" },
      });

      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          userId: newUser.id,
          companyId: companyIdA,
          employeeNumber: `EMP-A1-${suffix}`, // Already exists
          jobTitle: "Duplicate",
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Employee number already exists");
    });
  });

  // ============================================================
  // ATTENDANCE
  // ============================================================

  describe("Attendance", () => {
    let attendanceId: string;
    const today = new Date();
    today.setHours(9, 0, 0, 0);

    it("records check-in (people.view permission)", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          date: today.toISOString(),
          checkIn: new Date(today.getTime() + 30 * 60000).toISOString(), // 9:30 AM - late
          status: "present",
          location: "Office",
        });
      expect(res.status).toBe(201);
      expect(res.body.data.employeeId).toBe(employeeIdA1);
      expect(res.body.data.companyId).toBe(companyIdA);
      expect(res.body.data.checkIn).toBeDefined();
      expect(res.body.data.lateMinutes).toBeGreaterThanOrEqual(0); // Backend calculates late minutes
      attendanceId = res.body.data.id;

      // Verify in database
      const persisted = await prisma.attendance.findUnique({ where: { id: attendanceId } });
      expect(persisted).not.toBeNull();
      expect(persisted?.employeeId).toBe(employeeIdA1);
      expect(persisted?.lateMinutes).toBeGreaterThanOrEqual(0);
    });

    it("rejects duplicate attendance for same employee/date", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          date: today.toISOString(),
          checkIn: new Date().toISOString(),
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("already exists");
    });

    it("lists attendance for company", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBeGreaterThan(0);
      const record = data.find((a: any) => a.id === attendanceId);
      expect(record).toBeDefined();
    });

    it("lists attendance filtered by employeeId", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/attendance?employeeId=${employeeIdA1}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      expect(data.every((a: any) => a.employeeId === employeeIdA1)).toBe(true);
    });

    it("gets attendance by ID", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/attendance/${attendanceId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(attendanceId);
      expect(res.body.data.employee).toBeDefined();
      expect(res.body.data.employee.user).toBeDefined();
    });

    it("updates attendance (check-out) with people.correct_attendance permission", async () => {
      const checkOutTime = new Date(today.getTime() + 9 * 3600000 + 30 * 60000).toISOString(); // 6:30 PM
      const res = await request(app.getHttpServer())
        .put(`/api/v1/hr/attendance/${attendanceId}`)
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          checkOut: checkOutTime,
          status: "present",
          notes: "Normal day",
        });
      expect(res.status).toBe(200);
      expect(res.body.data.checkOut).toBeDefined();
      expect(res.body.data.notes).toBe("Normal day");

      // Verify in database
      const persisted = await prisma.attendance.findUnique({ where: { id: attendanceId } });
      expect(persisted?.checkOut).not.toBeNull();
      expect(persisted?.notes).toBe("Normal day");
    });

    it("prevents user from recording attendance for another employee without permission", async () => {
      // Create an EMPLOYEE role user (no people.correct_attendance permission)
      const empEmail = `hr-att-emp-${suffix}@darrow.test`;
      const hashedPassword = await bcrypt.hash(password, 12);
      const empUser = await prisma.user.create({
        data: { id: uuidv4(), email: empEmail, passwordHash: hashedPassword, name: "Attendance Emp" },
      });
      await prisma.companyMembership.create({
        data: { userId: empUser.id, companyId: companyIdA, role: "EMPLOYEE" },
      });
      const empLogin = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: empEmail, password });
      const empToken = empLogin.body.data.accessToken;

      // empUser tries to create attendance for employeeIdA1 (userA1's employee) - no correct_attendance perm
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${empToken}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          date: new Date(today.getTime() + 86400000).toISOString(), // tomorrow
          checkIn: new Date().toISOString(),
        });
      expect(res.status).toBe(403);
      expect(res.body.message).toContain("people.correct_attendance");
    });

    it("tenant A cannot access tenant B attendance by ID", async () => {
      // Create attendance for tenant B
      const bAttendance = await prisma.attendance.create({
        data: {
          employeeId: employeeIdB1,
          companyId: companyIdB,
          date: new Date(),
          checkIn: new Date(),
          status: "present",
        },
      });

      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/attendance/${bAttendance.id}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // LEAVE REQUESTS
  // ============================================================

  describe("Leave Requests", () => {
    let leaveRequestId: string;
    const startDate = new Date(Date.now() + 7 * 86400000); // Next week
    const endDate = new Date(Date.now() + 9 * 86400000);

    it("creates leave request (people.view permission for self)", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          type: "ANNUAL",
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          reason: "Vacation",
        });
      expect(res.status).toBe(201);
      expect(res.body.data.employeeId).toBe(employeeIdA1);
      expect(res.body.data.type).toBe("annual");
      expect(res.body.data.status).toBe("pending");
      expect(res.body.data.startDate).toBeDefined();
      expect(res.body.data.endDate).toBeDefined();
      leaveRequestId = res.body.data.id;

      // Verify in database
      const persisted = await prisma.leaveRequest.findUnique({ where: { id: leaveRequestId } });
      expect(persisted).not.toBeNull();
      expect(persisted?.type).toBe("ANNUAL");
      expect(persisted?.status).toBe("PENDING");
    });

    it("rejects leave request with endDate before startDate", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          type: "ANNUAL",
          startDate: endDate.toISOString(),
          endDate: startDate.toISOString(),
          reason: "Invalid",
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("End date must be after start date");
    });

    it("lists leave requests for company", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBeGreaterThan(0);
      const req = data.find((r: any) => r.id === leaveRequestId);
      expect(req).toBeDefined();
    });

    it("lists leave requests filtered by employeeId", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/leave-requests?employeeId=${employeeIdA1}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      expect(data.every((r: any) => r.employeeId === employeeIdA1)).toBe(true);
    });

    it("lists leave requests filtered by status", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/leave-requests?status=PENDING`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      expect(data.every((r: any) => r.status === "pending")).toBe(true);
    });

    it("gets leave request by ID", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/leave-requests/${leaveRequestId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(leaveRequestId);
      expect(res.body.data.employee).toBeDefined();
      expect(res.body.data.employee.user).toBeDefined();
    });

    it("approves leave request (people.approve_leave permission)", async () => {
      const res = await request(app.getHttpServer())
        .put(`/api/v1/hr/leave-requests/${leaveRequestId}`)
        .set("Authorization", `Bearer ${tokenA2}`)
        .send({
          status: "APPROVED",
        });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("approved");
      expect(res.body.data.approvedById).toBe(userIdA2);
      expect(res.body.data.approvedAt).toBeDefined();

      // Verify in database
      const persisted = await prisma.leaveRequest.findUnique({ where: { id: leaveRequestId } });
      expect(persisted?.status).toBe("APPROVED");
      expect(persisted?.approvedById).toBe(userIdA2);
      expect(persisted?.approvedAt).not.toBeNull();
    });

    it("prevents self-approval of leave request", async () => {
      // Create another leave request
      const res2 = await request(app.getHttpServer())
        .post("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          type: "SICK",
          startDate: new Date(Date.now() + 14 * 86400000).toISOString(),
          endDate: new Date(Date.now() + 15 * 86400000).toISOString(),
          reason: "Sick leave",
        });
      const newLeaveId = res2.body.data.id;

      // Try to approve own leave request
      const res = await request(app.getHttpServer())
        .put(`/api/v1/hr/leave-requests/${newLeaveId}`)
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({ status: "APPROVED" });
      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Cannot approve or reject your own leave request");
    });

    it("tenant A cannot access tenant B leave request by ID", async () => {
      // Create leave request for tenant B
      const bLeave = await prisma.leaveRequest.create({
        data: {
          employeeId: employeeIdB1,
          companyId: companyIdB,
          type: "ANNUAL",
          startDate: new Date(),
          endDate: new Date(Date.now() + 86400000),
          reason: "Test",
          status: "PENDING",
        },
      });

      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/leave-requests/${bLeave.id}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(404);
    });
  });

  // ============================================================
  // PERMISSIONS & RBAC
  // ============================================================

  describe("Permissions & RBAC", () => {
    it("salary hidden from non-managers in employee list", async () => {
      // userA2 doesn't have people.manage_employees permission (both are ADMIN so they do)
      // Create a non-admin user for this test
      const nonAdminEmail = `hr-nonadmin-${suffix}@darrow.test`;
      const hashedPassword = await bcrypt.hash(password, 12);
      const nonAdminUser = await prisma.user.create({
        data: {
          id: uuidv4(),
          email: nonAdminEmail,
          passwordHash: hashedPassword,
          name: "Non Admin",
        },
      });
      await prisma.companyMembership.create({
        data: { userId: nonAdminUser.id, companyId: companyIdA, role: "EMPLOYEE" },
      });
      const nonAdminLogin = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: nonAdminEmail, password });
      const nonAdminToken = nonAdminLogin.body.data.accessToken;

      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${nonAdminToken}`);
      expect(res.status).toBe(200);
      const otherEmployee = res.body.data.find((e: any) => e.userId === userIdA1);
      if (otherEmployee) {
        expect(otherEmployee.salary).toBeNull();
      }
    });

    it("salary visible to managers in employee list", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      const myEmployee = res.body.data.find((e: any) => e.userId === userIdA1);
      if (myEmployee) {
        expect(myEmployee.salary).not.toBeNull();
      }
    });

    it("salary hidden from non-managers in employee detail", async () => {
      const nonAdminEmail = `hr-nonadmin-${suffix}@darrow.test`;
      const nonAdminLogin = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: nonAdminEmail, password });
      const nonAdminToken = nonAdminLogin.body.data.accessToken;

      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/employees/${employeeIdA1}`)
        .set("Authorization", `Bearer ${nonAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.salary).toBeNull();
    });

    it("salary visible to managers in employee detail", async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/hr/employees/${employeeIdA1}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(res.status).toBe(200);
      expect(res.body.data.salary).not.toBeNull();
    });

    // Shared test user for permissions tests
    let empUser: any;
    let empRecord: any;
    let empToken: string;

    beforeAll(async () => {
      // Create a user without people.view_all_attendance (EMPLOYEE role)
      const empEmail = `hr-emp-${suffix}@darrow.test`;
      const hashedPassword = await bcrypt.hash(password, 12);
      empUser = await prisma.user.create({
        data: {
          id: uuidv4(),
          email: empEmail,
          passwordHash: hashedPassword,
          name: "Employee",
        },
      });
      await prisma.companyMembership.create({
        data: { userId: empUser.id, companyId: companyIdA, role: "EMPLOYEE" },
      });
      // Create employee record for this user
      empRecord = await prisma.employee.create({
        data: {
          userId: empUser.id,
          companyId: companyIdA,
          employeeNumber: `EMP-TEST-${suffix}`,
          jobTitle: "Test",
          joiningDate: new Date(),
        },
      });
      const empLogin = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: empEmail, password });
      empToken = empLogin.body.data.accessToken;
    });

    it("user without people.view_all_attendance sees only own attendance", async () => {
      // Create attendance for employeeIdA2
      await prisma.attendance.create({
        data: {
          employeeId: employeeIdA2,
          companyId: companyIdA,
          date: new Date(),
          checkIn: new Date(),
          status: "present",
        },
      });

      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${empToken}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      // Should only see own attendance
      expect(data.every((a: any) => a.employeeId === empRecord.id)).toBe(true);
    });

    it("user without people.approve_leave sees only own leave requests", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${empToken}`);
      expect(res.status).toBe(200);
      const data = res.body.data || res.body;
      // Should only see own leave requests
      expect(data.every((r: any) => r.employeeId === empRecord.id)).toBe(true);
    });
  });

  // ============================================================
  // PERSISTENCE VERIFICATION
  // ============================================================

  describe("PostgreSQL Persistence Verification", () => {
    it("employee persists after create → read → update → soft delete", async () => {
      const newUserEmail = `hr-persist-${suffix}@darrow.test`;
      const hashedPassword = await bcrypt.hash(password, 12);
      const newUser = await prisma.user.create({
        data: {
          id: uuidv4(),
          email: newUserEmail,
          passwordHash: hashedPassword,
          name: "Persist Test",
        },
      });
      await prisma.companyMembership.create({
        data: { userId: newUser.id, companyId: companyIdA, role: "EMPLOYEE" },
      });

      // Create
      const createRes = await request(app.getHttpServer())
        .post("/api/v1/hr/employees")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          userId: newUser.id,
          companyId: companyIdA,
          employeeNumber: `EMP-PERSIST-${suffix}`,
          jobTitle: "Persistence Test",
        });
      expect(createRes.status).toBe(201);
      const empId = createRes.body.data.id;

      // Verify create in DB
      let dbEmp = await prisma.employee.findUnique({ where: { id: empId } });
      expect(dbEmp).not.toBeNull();
      expect(dbEmp?.jobTitle).toBe("Persistence Test");

      // Read via API
      const readRes = await request(app.getHttpServer())
        .get(`/api/v1/hr/employees/${empId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(readRes.status).toBe(200);
      expect(readRes.body.data.jobTitle).toBe("Persistence Test");

      // Update
      const updateRes = await request(app.getHttpServer())
        .put(`/api/v1/hr/employees/${empId}`)
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({ jobTitle: "Updated Title" });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.jobTitle).toBe("Updated Title");

      // Verify update in DB
      dbEmp = await prisma.employee.findUnique({ where: { id: empId } });
      expect(dbEmp?.jobTitle).toBe("Updated Title");

      // Soft delete
      const deleteRes = await request(app.getHttpServer())
        .delete(`/api/v1/hr/employees/${empId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(deleteRes.status).toBe(200);

      // Verify soft delete in DB
      dbEmp = await prisma.employee.findUnique({ where: { id: empId } });
      expect(dbEmp?.deletedAt).not.toBeNull();
    });

    it("attendance persists after create → read → update", async () => {
      const testDate = new Date();
      testDate.setHours(8, 0, 0, 0);

      // Create
      const createRes = await request(app.getHttpServer())
        .post("/api/v1/hr/attendance")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          date: testDate.toISOString(),
          checkIn: new Date(testDate.getTime() + 60 * 60000).toISOString(),
          status: "present",
        });
      expect(createRes.status).toBe(201);
      const attId = createRes.body.data.id;

      // Verify create in DB
      let dbAtt = await prisma.attendance.findUnique({ where: { id: attId } });
      expect(dbAtt).not.toBeNull();
      expect(dbAtt?.status).toBe("present");

      // Read via API
      const readRes = await request(app.getHttpServer())
        .get(`/api/v1/hr/attendance/${attId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(readRes.status).toBe(200);
      expect(readRes.body.data.status).toBe("present");

      // Update (check-out)
      const checkOutTime = new Date(testDate.getTime() + 10 * 3600000).toISOString();
      const updateRes = await request(app.getHttpServer())
        .put(`/api/v1/hr/attendance/${attId}`)
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({ checkOut: checkOutTime, status: "present" });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.checkOut).toBeDefined();

      // Verify update in DB
      dbAtt = await prisma.attendance.findUnique({ where: { id: attId } });
      expect(dbAtt?.checkOut).not.toBeNull();
    });

    it("leave request persists after create → read → approve", async () => {
      const start = new Date(Date.now() + 20 * 86400000);
      const end = new Date(Date.now() + 22 * 86400000);

      // Create
      const createRes = await request(app.getHttpServer())
        .post("/api/v1/hr/leave-requests")
        .set("Authorization", `Bearer ${tokenA1}`)
        .send({
          employeeId: employeeIdA1,
          companyId: companyIdA,
          type: "ANNUAL",
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          reason: "Persistence test",
        });
      expect(createRes.status).toBe(201);
      const lrId = createRes.body.data.id;

      // Verify create in DB
      let dbLR = await prisma.leaveRequest.findUnique({ where: { id: lrId } });
      expect(dbLR).not.toBeNull();
      expect(dbLR?.status).toBe("PENDING");

      // Read via API
      const readRes = await request(app.getHttpServer())
        .get(`/api/v1/hr/leave-requests/${lrId}`)
        .set("Authorization", `Bearer ${tokenA1}`);
      expect(readRes.status).toBe(200);
      expect(readRes.body.data.status).toBe("pending");

      // Approve
      const approveRes = await request(app.getHttpServer())
        .put(`/api/v1/hr/leave-requests/${lrId}`)
        .set("Authorization", `Bearer ${tokenA2}`)
        .send({ status: "APPROVED" });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.status).toBe("approved");
      expect(approveRes.body.data.approvedById).toBe(userIdA2);

      // Verify approve in DB
      dbLR = await prisma.leaveRequest.findUnique({ where: { id: lrId } });
      expect(dbLR?.status).toBe("APPROVED");
      expect(dbLR?.approvedById).toBe(userIdA2);
      expect(dbLR?.approvedAt).not.toBeNull();
    });
  });
});