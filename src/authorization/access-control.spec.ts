import "reflect-metadata";
import { ExecutionContext, INestApplication, UnauthorizedException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { MemoryPrisma } from "../../test/helpers/memory-prisma.js";
import { configureApp } from "../app-setup.js";
import { AuditService } from "../audit/audit.service.js";
import { AuthService } from "../auth/auth.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PrismaService } from "../common/prisma.service.js";
import { CompaniesController } from "../companies/companies.controller.js";
import { CompaniesService } from "../companies/companies.service.js";
import { CompanyInvitationsController } from "../companies/invitations.controller.js";
import { CompanyInvitationsService } from "../companies/invitations.service.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";
import { ProvisioningService } from "../entitlements/provisioning.service.js";
import { AttendanceNotificationsCompatController } from "../hr/attendance-notifications-compat.controller.js";
import { AttendanceController } from "../hr/attendance.controller.js";
import { AttendanceService } from "../hr/attendance.service.js";
import { AttendanceCorrectionsService } from "../hr/attendance-corrections.service.js";
import { OvertimeService } from "../hr/overtime.service.js";
import { DailyReportsController } from "../hr/daily-reports.controller.js";
import { DailyReportsService } from "../hr/daily-reports.service.js";
import { EmployeesController } from "../hr/employees.controller.js";
import { EmployeesService } from "../hr/employees.service.js";
import { HrCompatController } from "../hr/hr-compat.controller.js";
import { LatenessController } from "../hr/lateness.controller.js";
import { DeductionCasesService, LatenessPoliciesService } from "../hr/lateness.service.js";
import { LeaveBalancesController } from "../hr/leave-balances.controller.js";
import { LeaveBalancesService } from "../hr/leave-balances.service.js";
import { LeaveEntitlementsController } from "../hr/leave-entitlements.controller.js";
import { LeaveEntitlementsService } from "../hr/leave-entitlements.service.js";
import { LeaveRequestsService } from "../hr/leave-requests.service.js";
import { PerformanceCyclesController } from "../hr/performance-cycles.controller.js";
import { ScheduleAssignmentsService, ScheduleTemplatesService } from "../hr/schedule.service.js";
import { ShiftsService } from "../hr/shifts.service.js";
import { PermissionsController } from "../permissions/permissions.controller.js";
import { PermissionsService } from "../permissions/permissions.service.js";
import { PlatformController } from "../platform/platform.controller.js";
import { TimeTrackingController } from "../tasks/time-tracking.controller.js";
import { UsersController } from "../users/users.controller.js";
import { UsersService } from "../users/users.service.js";
import { MembershipChangesService } from "./membership-changes.service.js";
import { RoleAssignmentPolicy } from "./role-assignment.policy.js";
import { ScopeService } from "./scope.service.js";
import { AuthorizationService } from "./authorization.service.js";

/**
 * Prompt 0 (F-01 to F-06, F-09, F-18): the real controllers, validation pipe and
 * PermissionsGuard over HTTP, on an in-memory database. ESC/SCP/ACT ids are those
 * of the security test plan. Real row locks are covered by
 * test/access-control.e2e-spec.ts.
 */
const CO = "co-a";
const MODELS = [
  "company", "companyMembership", "user", "employee", "department", "subscription", "invitation",
  "auditLog", "refreshToken", "passwordResetToken", "deductionCase", "payrollPayslip", "dailyReport",
  "employeeLeaveBalance", "employeeLeaveEntitlement", "leaveRequest", "leaveTypePolicy", "leaveCountryPolicy", "performanceCycle",
  "performanceAppraisal", "attendance", "employeeShiftAssignment",
  "attendanceNotification", "branch", "overtimeRequest", "attendanceCorrection",
];

let db: MemoryPrisma;
let app: INestApplication;
const audit = { record: jest.fn(async () => ({})), log: jest.fn(async () => ({})) };
const entitlements = { assertSeatAvailable: jest.fn(async () => undefined) };

function addMember(id: string, role: string, extra: Record<string, unknown> = {}) {
  db.tables.user.push({ id, email: `${id}@a.test`, name: id, deletedAt: null, passwordHash: "x" });
  db.tables.companyMembership.push({
    id: `m-${id}`, userId: id, companyId: CO, role, status: "ACTIVE",
    customPermissions: [], portalAccess: null, portalSubRoles: null, ...extra,
  });
  db.tables.employee.push({ id: `e-${id}`, userId: id, companyId: CO, employeeNumber: `N-${id}`, deletedAt: null });
}

const member = (userId: string) => db.tables.companyMembership.find((m) => m.userId === userId);
const byEmail = (email: string) => db.tables.user.find((u) => u.email === email);

type Method = "get" | "post" | "patch" | "delete";
function as(userId: string, method: Method, path: string, body?: object) {
  const call = (request(app.getHttpServer()) as any)[method](`/api/v1${path}`).set("x-user", userId);
  return body ? call.send(body) : call;
}
const codeOf = (res: any) => res.body.code ?? res.body.error?.code;

/** The three routes that change a member's role. */
const roleRoutes = (userId: string) => [
  `/users/${userId}/role`,
  `/permissions/members/${userId}/role`,
  `/companies/${CO}/memberships/${userId}/role`,
];

beforeEach(() => {
  for (const model of Object.keys(db.tables)) if (model !== "rolePermission") db.tables[model].length = 0;
  db.tables.company.push(
    { id: CO, name: "A", code: "EMP", ownerId: "owner", deletedAt: null, status: "ACTIVE" },
    { id: "co-b", name: "B", ownerId: "outsider", deletedAt: null, status: "ACTIVE" },
  );
  db.tables.subscription.push({
    companyId: CO, status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 1e9), plan: { maxUsers: 100 },
  });
  addMember("owner", "ADMIN");
  addMember("super", "SUPER_ADMIN");
  addMember("admin", "ADMIN");
  addMember("manager", "MANAGER");
  addMember("hr", "GLOBAL_HR_MANAGER");
  addMember("emp", "EMPLOYEE");
  addMember("emp2", "EMPLOYEE");
  addMember("viewer", "VIEWER");
  addMember("outsider", "ADMIN", { companyId: "co-b" });
});

beforeAll(async () => {
  db = new MemoryPrisma(MODELS);
  const moduleRef = await Test.createTestingModule({
    controllers: [
      UsersController, PermissionsController, CompaniesController, CompanyInvitationsController,
      EmployeesController, HrCompatController, LatenessController, DailyReportsController,
      LeaveBalancesController, LeaveEntitlementsController, PerformanceCyclesController, AttendanceController,
      AttendanceNotificationsCompatController,
    ],
    providers: [
      UsersService, PermissionsService, CompaniesService, CompanyInvitationsService, EmployeesService,
      DeductionCasesService, DailyReportsService, LeaveBalancesService, LeaveEntitlementsService,
      RoleAssignmentPolicy, MembershipChangesService, ScopeService, AuthorizationService,
      { provide: PrismaService, useValue: db },
      { provide: AuditService, useValue: audit },
      { provide: EntitlementService, useValue: entitlements },
      { provide: ProvisioningService, useValue: {} },
      { provide: LatenessPoliciesService, useValue: {} },
      { provide: ScheduleTemplatesService, useValue: {} },
      { provide: ScheduleAssignmentsService, useValue: {} },
      {
        provide: ShiftsService,
        useValue: { summary: async (_c: string, _f: Date, _t: Date, employeeId?: string) => ({ asked: employeeId ?? "ALL" }) },
      },
      {
        provide: AttendanceService,
        useValue: {
          findEmployeeByUserId: (userId: string, companyId: string) =>
            db.employee.findFirst({ where: { userId, companyId, deletedAt: null } }),
        },
      },
    ],
  })
    .overrideGuard(JwtAuthGuard)
    .useValue({
      canActivate(context: ExecutionContext) {
        const req = context.switchToHttp().getRequest();
        const id = req.headers["x-user"];
        if (!id) throw new UnauthorizedException();
        req.user = { id, userId: id, email: `${id}@a.test`, name: id };
        return true;
      },
    })
    .overrideGuard(EntitlementGuard)
    .useValue({ canActivate: () => true })
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
});

afterAll(() => app?.close());

describe("hiring", () => {
  const hire = (extra: object = {}) => ({ companyId: CO, email: "new@a.test", jobTitle: "Clerk", ...extra });

  it.each(["SUPER_ADMIN", "ADMIN", "MANAGER"])("ESC-01 a manager cannot hire a %s", async (role) => {
    const res = await as("manager", "post", "/hr/employees", hire({ role }));
    expect(res.status).toBe(403);
    expect(codeOf(res)).toBe("ASSIGNMENT_NOT_ALLOWED");
    expect(byEmail("new@a.test")).toBeUndefined();
    expect(db.tables.passwordResetToken).toHaveLength(0);
    expect(JSON.stringify(res.body)).not.toContain("setupToken");
  });

  it("ESC-02 nor through an existing userId, a member's email, or an email with an account", async () => {
    db.tables.user.push({ id: "loose", email: "loose@a.test", deletedAt: null });
    db.tables.employee.length = 0;
    for (const body of [
      hire({ userId: "emp", role: "SUPER_ADMIN" }),
      hire({ email: "emp@a.test", role: "SUPER_ADMIN" }),
      hire({ email: "loose@a.test", role: "SUPER_ADMIN" }),
    ]) {
      expect((await as("manager", "post", "/hr/employees", body)).status).toBe(403);
    }
    expect(member("loose")).toBeUndefined();
    expect(member("emp").role).toBe("EMPLOYEE");
    expect(db.tables.employee).toHaveLength(0);
  });

  it("answers a refused hire identically whether or not the email has an account", async () => {
    const strip = (res: any) => JSON.stringify({ status: res.status, message: res.body.message ?? res.body.error?.message });
    const known = await as("manager", "post", "/hr/employees", hire({ email: "outsider@a.test", role: "ADMIN" }));
    const unknown = await as("manager", "post", "/hr/employees", hire({ email: "nobody@a.test", role: "ADMIN" }));
    expect(strip(known)).toBe(strip(unknown));
  });

  it("ESC-03 an HR manager cannot attach permissions, even ones they hold", async () => {
    for (const permission of ["company.manage", "people.view"]) {
      const res = await as("hr", "post", "/hr/employees", hire({ role: "employee", permissions: [permission] }));
      expect(res.status).toBe(403);
    }
    expect(byEmail("new@a.test")).toBeUndefined();
  });

  it("ESC-04 a manager hires with no role field: EMPLOYEE, with the setup token", async () => {
    const res = await as("manager", "post", "/hr/employees", hire());
    expect(res.status).toBe(201);
    expect(res.body.data.setupToken).toMatch(/^[0-9a-f]{64}$/);
    expect(member(byEmail("new@a.test")!.id)).toMatchObject({ role: "EMPLOYEE", status: "ACTIVE", customPermissions: [] });
  });

  it("accepts the lowercase role and empty permissions the hire dialog sends", async () => {
    const res = await as("manager", "post", "/hr/employees", hire({ role: "viewer", permissions: [] }));
    expect(res.status).toBe(201);
    expect(member(byEmail("new@a.test")!.id).role).toBe("VIEWER");
  });

  it("an admin, whose rights come from the role, hires a manager with permissions they hold", async () => {
    const res = await as("admin", "post", "/hr/employees", hire({ role: "manager", permissions: ["finance.tax.manage"] }));
    expect(res.status).toBe(201);
    expect(member(byEmail("new@a.test")!.id)).toMatchObject({ role: "MANAGER", customPermissions: ["finance.tax.manage"] });
  });

  it("an HR manager hires an employee but not a manager", async () => {
    expect((await as("hr", "post", "/hr/employees", hire({ role: "manager" }))).status).toBe(403);
    expect((await as("hr", "post", "/hr/employees", hire({ role: "employee" }))).status).toBe(201);
  });

  it("does not switch a suspended admin back on, but does for an employee", async () => {
    db.tables.employee.length = 0;
    member("admin").status = "SUSPENDED";
    member("emp").status = "SUSPENDED";
    expect((await as("manager", "post", "/hr/employees", hire({ email: "admin@a.test" }))).status).toBe(403);
    expect(member("admin").status).toBe("SUSPENDED");
    expect((await as("manager", "post", "/hr/employees", hire({ email: "emp@a.test" }))).status).toBe(201);
    expect(member("emp").status).toBe("ACTIVE");
  });

  it("does not revive individual permissions the hirer lacks", async () => {
    db.tables.employee.length = 0;
    Object.assign(member("emp"), { status: "SUSPENDED", customPermissions: ["company.manage"] });
    expect((await as("manager", "post", "/hr/employees", hire({ email: "emp@a.test" }))).status).toBe(403);
    expect(member("emp").status).toBe("SUSPENDED");
  });

  it("does not say that an email belongs to another company", async () => {
    const res = await as("manager", "post", "/hr/employees", hire({ email: "outsider@a.test" }));
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).not.toMatch(/another company/i);
  });
});

describe("role changes, on all three routes", () => {
  it("ESC-05 nobody raises their own role", async () => {
    for (const path of roleRoutes("admin")) {
      const res = await as("admin", "patch", path, { role: "SUPER_ADMIN" });
      expect([path, res.status]).toEqual([path, 403]);
    }
    expect(member("admin").role).toBe("ADMIN");
  });

  it("an admin cannot make or change a super admin", async () => {
    for (const path of roleRoutes("emp")) {
      expect((await as("admin", "patch", path, { role: "SUPER_ADMIN" })).status).toBe(403);
    }
    for (const path of roleRoutes("super")) {
      expect((await as("admin", "patch", path, { role: "VIEWER" })).status).toBe(403);
    }
    expect(member("emp").role).toBe("EMPLOYEE");
    expect(member("super").role).toBe("SUPER_ADMIN");
  });

  it("ESC-06 an HR manager cannot demote an admin or a manager, but manages employees", async () => {
    for (const target of ["admin", "manager"]) {
      const res = await as("hr", "patch", `/permissions/members/${target}/role`, { role: "VIEWER" });
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toMatch(/ADMIN|MANAGER/);
    }
    expect((await as("hr", "patch", "/permissions/members/emp/role", { role: "VIEWER" })).status).toBe(200);
    expect(member("emp").role).toBe("VIEWER");
  });

  it("ESC-13 PLATFORM_ADMIN is never assignable", async () => {
    for (const path of roleRoutes("emp")) {
      expect((await as("super", "patch", path, { role: "PLATFORM_ADMIN" })).status).toBe(400);
    }
    const others: Array<[string, object]> = [
      ["/hr/employees", { companyId: CO, email: "n@a.test", jobTitle: "x", role: "PLATFORM_ADMIN" }],
      [`/companies/${CO}/memberships`, { userId: "emp", role: "PLATFORM_ADMIN" }],
      [`/companies/${CO}/invitations`, { email: "n@a.test", role: "PLATFORM_ADMIN" }],
    ];
    for (const [path, body] of others) expect((await as("super", "post", path, body)).status).toBe(400);
  });

  it("an admin still manages managers, HR managers, employees and viewers", async () => {
    for (const target of ["manager", "hr", "emp", "viewer"]) {
      for (const path of roleRoutes(target)) {
        expect((await as("admin", "patch", path, { role: "EMPLOYEE" })).status).toBe(200);
      }
      expect(member(target).role).toBe("EMPLOYEE");
    }
  });

  it("the owner may grant super admin even with the ADMIN role", async () => {
    expect((await as("owner", "patch", "/users/emp/role", { role: "SUPER_ADMIN" })).status).toBe(200);
  });

  it("protects the owner from demotion", async () => {
    for (const path of roleRoutes("owner")) {
      const res = await as("super", "patch", path, { role: "EMPLOYEE" });
      expect([res.status, codeOf(res)]).toEqual([409, "OWNER_PROTECTED"]);
    }
  });

  it("answers 404 for a member of another company", async () => {
    expect((await as("admin", "patch", "/users/outsider/role", { role: "VIEWER" })).status).toBe(404);
    expect(member("outsider").role).toBe("ADMIN");
  });
});

describe("status and removal", () => {
  const attempts = (id: string): Array<[Method, string, object?]> => [
    ["patch", `/users/${id}/status`, { status: "SUSPENDED" }],
    ["patch", `/users/${id}/deactivate`],
    ["delete", `/users/${id}`],
    ["delete", `/users/by-email/${id}@a.test`],
    ["patch", `/companies/${CO}/memberships/${id}/status`, { status: "SUSPENDED" }],
    ["post", `/companies/${CO}/memberships/${id}/suspend`],
    ["delete", `/companies/${CO}/memberships/${id}`],
  ];

  it("ESC-07 an admin cannot suspend or remove the owner or a super admin", async () => {
    for (const [method, path, body] of attempts("owner")) {
      const res = await as("admin", method, path, body);
      expect([path, res.status, codeOf(res)]).toEqual([path, 409, "OWNER_PROTECTED"]);
    }
    for (const [method, path, body] of attempts("super")) {
      const res = await as("admin", method, path, body);
      expect([path, res.status, codeOf(res)]).toEqual([path, 403, "ASSIGNMENT_NOT_ALLOWED"]);
    }
    expect(member("owner").status).toBe("ACTIVE");
    expect(member("super").status).toBe("ACTIVE");
  });

  it("suspends, reactivates and removes an ordinary member", async () => {
    db.tables.refreshToken.push({ id: "t", userId: "emp" });
    expect((await as("admin", "patch", "/users/emp/deactivate")).status).toBe(200);
    expect(member("emp").status).toBe("SUSPENDED");
    expect(db.tables.refreshToken).toHaveLength(0);
    expect((await as("admin", "patch", "/users/emp/activate")).status).toBe(200);
    expect(member("emp").status).toBe("ACTIVE");
    expect((await as("admin", "delete", "/users/emp")).status).toBe(200);
    expect(member("emp")).toBeUndefined();
  });

  it("does not tell whether an email has an account elsewhere", async () => {
    const elsewhere = await as("admin", "delete", "/users/by-email/outsider@a.test");
    const nowhere = await as("admin", "delete", "/users/by-email/nobody@a.test");
    expect([elsewhere.status, nowhere.status]).toEqual([404, 404]);
    expect(elsewhere.body.message).toEqual(nowhere.body.message);
  });

  // The owner here is an ordinary employee, so two admins are all there is.
  const onlyTwoAdmins = () => {
    member("owner").role = "EMPLOYEE";
    member("super").role = "EMPLOYEE";
    addMember("admin2", "ADMIN");
  };
  const activeAdmins = () =>
    db.tables.companyMembership.filter(
      (m) => m.companyId === CO && m.status === "ACTIVE" && ["ADMIN", "SUPER_ADMIN"].includes(m.role),
    );

  it("ESC-08 the last admin cannot be demoted, suspended or removed", async () => {
    onlyTwoAdmins();
    member("admin2").role = "EMPLOYEE";
    member("owner").customPermissions = ["company.manage", "users.manage_roles"];
    const tries: Array<[Method, string, object?]> = [
      ...attempts("admin"),
      ...roleRoutes("admin").map((p): [Method, string, object] => ["patch", p, { role: "VIEWER" }]),
    ];
    for (const [method, path, body] of tries) {
      const res = await as("owner", method, path, body);
      expect([path, res.status, codeOf(res)]).toEqual([path, 409, "LAST_ADMIN"]);
    }
    expect(member("admin")).toMatchObject({ role: "ADMIN", status: "ACTIVE" });
  });

  it("ESC-08 two demotions at once leave one admin", async () => {
    onlyTwoAdmins();
    member("owner").customPermissions = ["company.manage"];
    const results = await Promise.all([
      as("owner", "patch", "/users/admin/role", { role: "EMPLOYEE" }),
      as("owner", "patch", "/users/admin2/role", { role: "EMPLOYEE" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(activeAdmins()).toHaveLength(1);
  });

  it("ESC-08 two admins demoting each other at once leave one admin", async () => {
    onlyTwoAdmins();
    const results = await Promise.all([
      as("admin", "patch", "/users/admin2/role", { role: "EMPLOYEE" }),
      as("admin2", "patch", "/users/admin/role", { role: "EMPLOYEE" }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(activeAdmins()).toHaveLength(1);
  });

  it("DELETE /users/me works, except for the owner and the last admin", async () => {
    expect((await as("emp", "delete", "/users/me")).status).toBe(200);
    expect(member("emp").status).toBe("REMOVED");
    expect(codeOf(await as("owner", "delete", "/users/me"))).toBe("OWNER_PROTECTED");
    onlyTwoAdmins();
    expect((await as("admin2", "delete", "/users/me")).status).toBe(200);
    const last = await as("admin", "delete", "/users/me");
    expect([last.status, codeOf(last)]).toEqual([409, "LAST_ADMIN"]);
    expect(db.tables.user.find((u) => u.id === "admin")!.deletedAt).toBeNull();
  });
});

describe("adding members and invitations", () => {
  it("holds membership add to the ceiling, also when it revives an old membership", async () => {
    db.tables.user.push({ id: "loose", email: "loose@a.test", deletedAt: null });
    const path = `/companies/${CO}/memberships`;
    expect((await as("admin", "post", path, { userId: "loose", role: "SUPER_ADMIN" })).status).toBe(403);
    expect((await as("admin", "post", path, { userId: "loose", role: "MANAGER", portalAccess: ["portals.crm"] })).status).toBe(201);
    expect(member("loose").portalAccess).toEqual(["crm"]);
    member("super").status = "REMOVED";
    expect((await as("admin", "post", path, { userId: "super", role: "VIEWER" })).status).toBe(403);
    expect(member("super")).toMatchObject({ role: "SUPER_ADMIN", status: "REMOVED" });
  });

  it("ESC-14 an invitation cannot carry a higher role than the sender may assign", async () => {
    const path = `/companies/${CO}/invitations`;
    member("hr").customPermissions = ["company.manage"];
    expect((await as("hr", "post", path, { email: "n@a.test", role: "MANAGER" })).status).toBe(403);
    expect((await as("admin", "post", path, { email: "n@a.test", role: "SUPER_ADMIN" })).status).toBe(403);
    expect(db.tables.invitation).toHaveLength(0);
    expect((await as("admin", "post", path, { email: "n@a.test", role: "MANAGER" })).status).toBe(201);
    // No list means no restriction: NULL, not [].
    expect(db.tables.invitation[0].portalAccess).toBeNull();
  });

  const invite = (extra: object = {}) =>
    db.tables.invitation.push({
      id: "tok", companyId: CO, email: "guest@a.test", role: "MANAGER", status: "PENDING",
      invitedByUserId: "admin", expiresAt: new Date(Date.now() + 1e8), portalAccess: [], ...extra,
    });

  it("an accepted invitation stores the portal list normalised, on both accept paths", async () => {
    db.tables.user.push({ id: "guest", email: "guest@a.test", deletedAt: null });
    invite();
    expect((await as("guest", "post", `/companies/${CO}/invitations/tok/accept`)).status).toBe(201);
    expect(member("guest")).toMatchObject({ role: "MANAGER", portalAccess: null });

    db.tables.invitation.length = 0;
    invite({ email: "fresh@a.test", portalAccess: ["portals.chat"] });
    const auth = new AuthService(db as any, { sign: () => "t" } as any, {} as any, entitlements as any);
    await auth.acceptInvitation({ token: "tok", email: "fresh@a.test", password: "Password1!", name: "F" });
    expect(member(byEmail("fresh@a.test")!.id).portalAccess).toEqual(["chat"]);
  });

  it("refuses an invitation whose sender may no longer send it, until someone resends it", async () => {
    invite();
    member("admin").role = "EMPLOYEE";
    const auth = new AuthService(db as any, { sign: () => "t" } as any, {} as any, entitlements as any);
    const accept = () => auth.acceptInvitation({ token: "tok", email: "guest@a.test", password: "Password1!", name: "G" });
    await expect(accept()).rejects.toMatchObject({ response: { code: "ASSIGNMENT_NOT_ALLOWED" } });
    expect(byEmail("guest@a.test")).toBeUndefined();
    expect((await as("super", "post", `/companies/${CO}/invitations/tok/resend`)).status).toBe(201);
    await accept();
    expect(member(byEmail("guest@a.test")!.id).role).toBe("MANAGER");
  });

  /** Accepts the pending invitation on one of the two routes; returns the refusal code, if any. */
  const acceptOn: Record<string, () => Promise<string | undefined>> = {
    "sign-up": async () => {
      const auth = new AuthService(db as any, { sign: () => "t" } as any, {} as any, entitlements as any);
      return auth
        .acceptInvitation({ token: "tok", email: "guest@a.test", password: "Password1!", name: "G" })
        .then(() => undefined, (error) => error.response?.code ?? String(error));
    },
    "signed-in": async () => {
      db.tables.user.push({ id: "guest", email: "guest@a.test", deletedAt: null });
      const res = await as("guest", "post", `/companies/${CO}/invitations/tok/accept`);
      return res.status === 201 ? undefined : codeOf(res);
    },
  };

  describe.each(Object.keys(acceptOn))("accepting (%s)", (route) => {
    const staff = (extra: object = {}) =>
      db.tables.user.push({ id: "staff", email: "staff@d.test", isPlatformAdmin: true, deletedAt: null, ...extra });

    it.each([
      ["platform staff outside the company", "staff", () => staff()],
      ["platform staff with a PLATFORM_ADMIN membership", "staff", () => {
        staff();
        db.tables.companyMembership.push({ id: "m-staff", userId: "staff", companyId: CO, role: "PLATFORM_ADMIN", status: "ACTIVE" });
      }],
      ["nobody", "", () => undefined],
      ["nobody (null)", null, () => undefined],
      ["an id that belongs to no account", "system", () => undefined],
    ])("honours an invitation from %s", async (_name, invitedByUserId, arrange) => {
      arrange();
      invite({ invitedByUserId });
      expect(await acceptOn[route]()).toBeUndefined();
      expect(member(byEmail("guest@a.test")!.id)).toMatchObject({ role: "MANAGER", status: "ACTIVE" });
    });

    it.each([
      ["a removed member", "admin", () => void (member("admin").status = "REMOVED")],
      ["an account whose membership was deleted", "admin", () => {
        db.tables.companyMembership = db.tables.companyMembership.filter((m) => m.userId !== "admin");
      }],
      ["an admin of another company", "outsider", () => undefined],
      ["deactivated platform staff", "staff", () => staff({ deletedAt: new Date() })],
    ])("refuses an invitation from %s", async (_name, invitedByUserId, arrange) => {
      arrange();
      invite({ invitedByUserId });
      expect(await acceptOn[route]()).toBe("ASSIGNMENT_NOT_ALLOWED");
      expect(member("guest")).toBeUndefined();
    });
  });

  it("platform staff with a PLATFORM_ADMIN membership can still create and resend invitations", async () => {
    addMember("staff", "PLATFORM_ADMIN");
    byEmail("staff@a.test")!.isPlatformAdmin = true;
    const path = `/companies/${CO}/invitations`;
    expect((await as("staff", "post", path, { email: "n@a.test", role: "MANAGER" })).status).toBe(201);
    const { id } = db.tables.invitation[0];
    expect((await as("staff", "post", `${path}/${id}/resend`)).status).toBe(201);
    // The membership role alone proves nothing: the account must be platform staff.
    byEmail("staff@a.test")!.isPlatformAdmin = false;
    expect((await as("staff", "post", path, { email: "n2@a.test", role: "VIEWER" })).status).toBe(403);
  });
});

describe("individual permissions and portals", () => {
  const set = (actor: string, target: string, customPermissions: string[]) =>
    as(actor, "patch", `/users/${target}/custom-permissions`, { customPermissions });

  it("ESC-09 nobody edits their own permissions or portals", async () => {
    expect((await set("admin", "admin", ["finance.tax.manage"])).status).toBe(403);
    expect((await as("admin", "patch", "/users/admin/portal-access", { portalAccess: ["crm"] })).status).toBe(403);
    expect(member("admin")).toMatchObject({ customPermissions: [], portalAccess: null });
  });

  it("ESC-10 grants only known permissions the actor holds", async () => {
    member("hr").customPermissions = ["company.manage"];
    expect((await set("hr", "emp", ["finance.tax.manage"])).status).toBe(403);
    const unknown = await set("admin", "emp", ["not.a.permission"]);
    expect([unknown.status, codeOf(unknown)]).toEqual([400, "PERMISSION_NOT_ASSIGNABLE"]);
    expect(member("emp").customPermissions).toEqual([]);
    expect((await set("admin", "emp", ["people.view_all_reports", "people.view_all_reports"])).status).toBe(200);
    expect(member("emp").customPermissions).toEqual(["people.view_all_reports"]);
  });

  it("existing grants can be kept or removed by someone who does not hold them", async () => {
    member("hr").customPermissions = ["company.manage"];
    member("emp").customPermissions = ["finance.tax.manage", "old.unknown"];
    expect((await set("hr", "emp", ["finance.tax.manage"])).status).toBe(200);
    expect((await set("hr", "emp", [])).status).toBe(200);
    expect(member("emp").customPermissions).toEqual([]);
  });

  it("an admin cannot touch a super admin's permissions", async () => {
    expect((await set("admin", "super", [])).status).toBe(403);
  });

  it.each([
    [["crm"], ["crm"]],
    [["portals.crm", "crm"], ["crm"]],
    [[], null],
    [null, null],
    [true, null],
  ])("saves portalAccess %j as %j", async (sent, stored) => {
    expect((await as("admin", "patch", "/users/emp/portal-access", { portalAccess: sent })).status).toBe(200);
    expect(member("emp").portalAccess).toEqual(stored);
  });
});

describe("platform staff routes", () => {
  const changes = () => new MembershipChangesService(db as any);
  const m = (id: string) => ({ id: `m-${id}`, userId: id, companyId: CO });

  it("keep the owner, one admin and company roles only", async () => {
    await expect(changes().changeByPlatform(m("emp"), { role: "PLATFORM_ADMIN" as any })).rejects.toMatchObject({ status: 400 });
    await expect(changes().changeByPlatform(m("owner"), { status: "SUSPENDED" })).rejects.toMatchObject({
      response: { code: "OWNER_PROTECTED" },
    });
    member("owner").role = "EMPLOYEE";
    member("super").role = "EMPLOYEE";
    await expect(changes().changeByPlatform(m("admin"), { role: "VIEWER" })).rejects.toMatchObject({
      response: { code: "LAST_ADMIN" },
    });
  });

  it("are wired to those checks and still change ordinary members", async () => {
    const controller = new PlatformController(
      db as any, audit as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
    );
    const req = { user: { id: "staff", email: "s@droo.test" }, headers: {} } as any;
    await controller.changeUserRole(req, "emp", { role: "MANAGER" });
    await controller.changeUserStatus(req, "emp2", { status: "SUSPENDED" });
    expect([member("emp").role, member("emp2").status]).toEqual(["MANAGER", "SUSPENDED"]);
    await expect(controller.changeUserStatus(req, "owner", { status: "REMOVED" })).rejects.toMatchObject({ status: 409 });
  });
});

describe("HR reads", () => {
  const PEOPLE = ["emp", "emp2"];
  beforeEach(() => {
    db.tables.performanceCycle.push({ id: "cy", companyId: CO });
    db.tables.leaveTypePolicy.push({ companyId: CO, leaveType: "ANNUAL", annualAllocated: 2100 });
    for (const id of PEOPLE) {
      const own = { companyId: CO, employeeId: `e-${id}` };
      db.tables.deductionCase.push({ id: `c-${id}`, ...own, subjectUserId: id, status: "PENDING_REVIEW" });
      db.tables.dailyReport.push({ id: `r-${id}`, ...own, attendanceId: `at-${id}` });
      db.tables.employeeLeaveBalance.push({ id: `b-${id}`, ...own, allocated: 100, used: 0, pending: 0 });
      db.tables.performanceAppraisal.push({ id: `p-${id}`, ...own, cycleId: "cy" });
    }
  });

  const lists = [
    "/hr/deduction-cases", "/hr/lateness/cases", "/hr/daily-reports", "/daily-reports",
    "/hr/leave-balances", "/hr/leave-entitlements", "/performance-cycles/cy/appraisals",
  ];
  const employeesIn = (res: any) => {
    const data = res.body.data.records ?? res.body.data;
    return [...new Set(data.map((row: any) => row.employeeId))].sort();
  };

  it.each(lists)("SCP-04 GET %s: an employee sees own rows, HR sees all", async (path) => {
    const own = await as("emp", "get", path);
    expect(own.status).toBe(200);
    expect(employeesIn(own)).toEqual(["e-emp"]);
    const all = await as("hr", "get", path);
    expect(employeesIn(all)).toEqual(expect.arrayContaining(["e-emp", "e-emp2"]));
  });

  it.each(lists)("GET %s is empty for a member without an employee file or cases", async (path) => {
    db.tables.employee = db.tables.employee.filter((e) => e.userId !== "emp");
    db.tables.deductionCase.length = 0;
    const res = await as("emp", "get", path);
    expect(res.status).toBe(200);
    expect(employeesIn(res)).toEqual([]);
  });

  it.each([
    "/hr/deduction-cases/c-", "/hr/lateness/cases/c-", "/hr/daily-reports/r-", "/daily-reports/r-",
    "/daily-reports/attendance/at-", "/hr/leave-balances/b-",
  ])("SCP-04 GET %s:id answers 404 for a colleague's record", async (path) => {
    expect((await as("emp", "get", `${path}emp2`)).status).toBe(404);
    expect((await as("emp", "get", `${path}emp`)).status).toBe(200);
    expect((await as("hr", "get", `${path}emp2`)).status).toBe(200);
  });

  it.each([
    "/hr/daily-reports?employeeId=", "/daily-reports?employeeId=", "/hr/leave-balances?employeeId=",
    "/hr/leave-entitlements?employeeId=", "/hr/attendance/summary?employeeId=",
  ])("SCP-05 GET %s answers 403 for a colleague", async (path) => {
    expect((await as("emp", "get", `${path}e-emp2`)).status).toBe(403);
    expect((await as("emp", "get", `${path}e-emp`)).status).toBe(200);
    expect((await as("hr", "get", `${path}e-emp2`)).status).toBe(200);
  });

  it("SCP-05 a colleague's report by date is refused too", async () => {
    expect((await as("emp", "get", "/hr/daily-reports/employee/e-emp2/date/2026-12-01")).status).toBe(403);
    expect((await as("emp", "get", "/hr/daily-reports/employee/e-emp/date/2026-12-01")).status).toBe(200);
  });

  it("SCP-04 attendance summary covers only the caller", async () => {
    expect((await as("emp", "get", "/hr/attendance/summary")).body.data).toEqual({ asked: "e-emp" });
    expect((await as("hr", "get", "/hr/attendance/summary")).body.data).toEqual({ asked: "ALL" });
  });
});

describe("HR writes open to people.view", () => {
  beforeEach(() => {
    for (const id of ["emp", "emp2"]) {
      db.tables.attendance.push({ id: `at-${id}`, companyId: CO, employeeId: `e-${id}`, date: new Date("2026-12-01"), checkOut: null });
      db.tables.attendanceNotification.push({ id: `n-${id}`, companyId: CO, employeeId: `e-${id}`, isRead: false });
    }
  });
  const report = (id: string) => ({
    employeeId: `e-${id}`, attendanceId: `at-${id}`, employeeName: id, summary: "done", tasksCompleted: [], tasksInProgress: [],
  });
  const unread = () => db.tables.attendanceNotification.filter((n) => !n.isRead).map((n) => n.id);

  it("POST /daily-reports: an employee cannot report for a colleague", async () => {
    const res = await as("emp", "post", "/daily-reports", report("emp2"));
    expect([res.status, codeOf(res)]).toEqual([403, "INSUFFICIENT_PERMISSION"]);
    expect(db.tables.dailyReport).toHaveLength(0);
  });

  it("POST /daily-reports: not with one's own employeeId and a colleague's attendance either", async () => {
    const res = await as("emp", "post", "/daily-reports", { ...report("emp"), attendanceId: "at-emp2" });
    expect(res.status).toBe(400);
    expect(db.tables.dailyReport).toHaveLength(0);
  });

  it("POST /daily-reports: refused without an employee file", async () => {
    db.tables.employee = db.tables.employee.filter((e) => e.userId !== "emp");
    expect((await as("emp", "post", "/daily-reports", report("emp2"))).status).toBe(403);
  });

  it("POST /daily-reports: works for oneself, and for others with people.manage_employees", async () => {
    expect((await as("emp", "post", "/daily-reports", report("emp"))).status).toBe(201);
    expect((await as("hr", "post", "/daily-reports", report("emp2"))).status).toBe(201);
    expect(db.tables.dailyReport.map((r) => r.employeeId)).toEqual(["e-emp", "e-emp2"]);
  });

  it("marking attendance notifications read touches only the caller's own", async () => {
    expect((await as("emp", "patch", "/hr/attendance/notifications/n-emp2/read")).status).toBe(404);
    expect((await as("emp", "post", "/hr/attendance/notifications/mark-all-read")).body.data).toEqual({ updated: 1 });
    expect(unread()).toEqual(["n-emp2"]);
    db.tables.attendanceNotification[0].isRead = false;
    expect((await as("emp", "patch", "/hr/attendance/notifications/n-emp/read")).status).toBe(200);
    expect(unread()).toEqual(["n-emp2"]);
  });

  it("someone without an employee file marks nothing, and HR marks everyone's", async () => {
    db.tables.employee = db.tables.employee.filter((e) => e.userId !== "emp");
    expect((await as("emp", "post", "/hr/attendance/notifications/mark-all-read")).body.data).toEqual({ updated: 0 });
    expect((await as("hr", "post", "/hr/attendance/notifications/mark-all-read")).body.data).toEqual({ updated: 2 });
  });

  it("attendance and leave requests for a colleague are refused by their services", async () => {
    const attendance = new AttendanceService(db as any, audit as any);
    const leave = new LeaveRequestsService(db as any, {} as any, audit as any, {} as any);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view"] };
    const colleague = { employeeId: "e-emp2", companyId: CO };
    for (const attempt of [
      () => attendance.create({ ...colleague } as any, CO, caller),
      () => attendance.checkIn(CO, caller, colleague),
      () => attendance.selfCheckOut(CO, caller, colleague),
      () => leave.create({ ...colleague, type: "ANNUAL", reason: "x" } as any, CO, caller),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ status: 403 });
    }
    // A break names only the session, and only an own one is found.
    await expect(attendance.selfBreak(CO, caller, { attendanceId: "at-emp2" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("deduction case status", () => {
  const patch = (actor: string, status?: string, note?: string) =>
    as(actor, "patch", "/hr/deduction-cases/c1/status", status === undefined ? {} : { status, note });
  beforeEach(() => {
    db.tables.deductionCase.push({ id: "c1", companyId: CO, employeeId: "e-emp", subjectUserId: "emp", status: "APPROVED" });
  });

  it.each(["posted", "POSTED"])("ACT-02 %s needs the posting permission, not the deciding one", async (status) => {
    const res = await patch("hr", status);
    expect([res.status, codeOf(res)]).toEqual([403, "MISSING_PERMISSION"]);
    expect(db.tables.deductionCase[0].status).toBe("APPROVED");
  });

  it("lets the deciding permission reject, and the posting one post", async () => {
    expect((await patch("admin", "posted")).status).toBe(200);
    db.tables.deductionCase[0].status = "PENDING_REVIEW";
    expect((await patch("hr", "rejected")).status).toBe(400); // a reason is required
    expect((await patch("hr", "rejected", "excused")).status).toBe(200);
  });

  it.each(["bogus", "constructor", undefined])("answers 400 for status %s", async (status) => {
    const res = await patch("admin", status);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain("subjectUserId");
  });
});

describe("time logs", () => {
  it.each([
    [["tasks.approve"], true],
    [["projects.manage"], true],
    [["tasks.edit"], false],
  ])("F-18 %j deletes a colleague's log: %s", async (permissions, isManager) => {
    const service = { remove: jest.fn(async () => ({})) };
    await new TimeTrackingController(service as any).remove({ companyId: CO, id: "u", permissions }, "log");
    expect(service.remove).toHaveBeenCalledWith(CO, "u", "log", isManager);
  });
});

describe("HR write scope enforcement", () => {
  let scopeService: ScopeService;
  let authz: AuthorizationService;

  beforeAll(() => {
    scopeService = new ScopeService(db as any);
    authz = new AuthorizationService(db as any);
  });

  beforeEach(async () => {
    // Ensure leave balances exist for self-service leave creation tests
    for (const id of ["emp", "emp2"]) {
      const existing = db.tables.employeeLeaveBalance.find((b) => b.employeeId === `e-${id}`);
      if (!existing) {
        db.tables.employeeLeaveBalance.push({
          id: `b-${id}`, companyId: CO, employeeId: `e-${id}`,
          leaveType: "ANNUAL", year: new Date().getFullYear(), allocated: 2100, used: 0, pending: 0,
        });
      }
    }
    const existingPolicy = db.tables.leaveTypePolicy.find((p) => p.companyId === CO && p.leaveType === "ANNUAL");
    if (!existingPolicy) {
      db.tables.leaveTypePolicy.push({ companyId: CO, leaveType: "ANNUAL", annualAllocated: 2100 });
    }
  });

  it("attendance create for a colleague is blocked by OWN scope even with correct_attendance permission", async () => {
    member("emp").customPermissions = ["people.correct_attendance"];
    const access = await authz.load("emp");
    const attendance = new AttendanceService(db as any, {} as any, audit as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.correct_attendance"] };
    await expect(
      attendance.create({ employeeId: "e-emp2", companyId: CO } as any, CO, caller, access),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.tables.attendance.find((a) => a.employeeId === "e-emp2")).toBeUndefined();
  });

  it("attendance check-in for a colleague is blocked by OWN scope even with correct_attendance permission", async () => {
    member("emp").customPermissions = ["people.correct_attendance"];
    const access = await authz.load("emp");
    const attendance = new AttendanceService(db as any, {} as any, audit as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.correct_attendance"] };
    await expect(
      attendance.checkIn(CO, caller, { employeeId: "e-emp2" } as any, access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("attendance create for oneself is allowed with correct_attendance permission", async () => {
    member("emp").customPermissions = ["people.correct_attendance"];
    const access = await authz.load("emp");
    const attendance = new AttendanceService(db as any, {} as any, audit as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.correct_attendance"] };
    const result = await attendance.create(
      { employeeId: "e-emp", companyId: CO, date: "2026-12-05" } as any,
      CO, caller, access,
    );
    expect(result.employeeId).toBe("e-emp");
    expect(db.tables.attendance.find((a) => a.employeeId === "e-emp" && a.date.toISOString().slice(0, 10) === "2026-12-05")).toBeDefined();
  });

  it("leave create for a colleague is blocked by OWN scope even with approve_leave permission", async () => {
    member("emp").customPermissions = ["people.approve_leave"];
    const access = await authz.load("emp");
    const leave = new LeaveRequestsService(db as any, {} as any, audit as any, {} as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.approve_leave"] };
    await expect(
      leave.create({
        employeeId: "e-emp2", companyId: CO, type: "ANNUAL",
        startDate: new Date("2026-12-05"), endDate: new Date("2026-12-05"), reason: "x",
      } as any, CO, caller, access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("leave create for oneself is allowed with approve_leave permission", async () => {
    member("emp").customPermissions = ["people.approve_leave"];
    const access = await authz.load("emp");
    const leaveBalances = {
      daysBetween: (start: Date, end: Date) => Math.floor((end.getTime() - start.getTime()) / 86400000) + 1,
      toMinor: (days: number) => days * 100,
      ensureAllocation: async () => ({ enforced: true }),
      assertSufficient: async () => undefined,
      applyDelta: async () => undefined,
    };
    const notifications = {
      notifyUser: async () => undefined,
      notifyCompanyAdmins: async () => undefined,
    };
    const leave = new LeaveRequestsService(db as any, leaveBalances as any, audit as any, notifications as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.approve_leave"] };
    const result = await leave.create({
      employeeId: "e-emp", companyId: CO, type: "ANNUAL",
      startDate: new Date("2026-12-05"), endDate: new Date("2026-12-05"), reason: "x",
    } as any, CO, caller, access);
    expect(result.employeeId).toBe("e-emp");
  });

  it("employee update for a colleague is blocked by OWN people.employees scope", async () => {
    const access: any = {
      userId: "emp", companyId: CO, membershipId: "m-emp",
      scopes: { "people.employees": "OWN" },
    };
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    await expect(
      employees.update("e-emp2", { jobTitle: "Changed" }, CO, "emp", access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("employee remove for a colleague is blocked by OWN people.employees scope", async () => {
    const access: any = {
      userId: "emp", companyId: CO, membershipId: "m-emp",
      scopes: { "people.employees": "OWN" },
    };
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    await expect(
      employees.remove("e-emp2", CO, "emp", access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("employee update for oneself is allowed with OWN people.employees scope", async () => {
    const access: any = {
      userId: "emp", companyId: CO, membershipId: "m-emp",
      scopes: { "people.employees": "OWN" },
    };
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    const result = await employees.update("e-emp", { jobTitle: "Changed" }, CO, "emp", access);
    expect(result.id).toBe("e-emp");
  });

  it("employee create for a colleague is blocked by OWN people.employees scope", async () => {
    const access: any = {
      userId: "emp", companyId: CO, membershipId: "m-emp",
      scopes: { "people.employees": "OWN" },
    };
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    await expect(
      employees.create(
        { userId: "emp2", companyId: CO, jobTitle: "Clerk", employeeNumber: "N-999" } as any,
        CO, "emp", undefined, access,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("COMPANY people.employees scope allows create/update/remove for any employee in the company", async () => {
    const access: any = {
      userId: "admin", companyId: CO, membershipId: "m-admin",
      scopes: { "people.employees": "COMPANY" },
    };
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    // Update another employee should be allowed under COMPANY scope
    const result = await employees.update("e-emp2", { jobTitle: "Changed by admin" }, CO, "admin", access);
    expect(result.id).toBe("e-emp2");
  });

  const scopedAccess = (
    userId: string,
    scopes: Record<string, string>,
    branchIds: string[] = [],
  ): any => {
    const m = member(userId);
    return {
      userId,
      companyId: CO,
      membershipId: m.id,
      isOwner: false,
      role: { kind: "system" as const, slug: m.role, customRoleId: null },
      permissions: new Set<string>(),
      scopes,
      branchIds,
      version: "test",
    };
  };

  function orgSetup() {
    db.companyMembership.update({
      where: { id: "m-emp" },
      data: { branchId: "br-a" },
    });
    db.tables.branch.push(
      { id: "br-a", companyId: CO, name: "A", deletedAt: null },
      { id: "br-b", companyId: CO, name: "B", deletedAt: null },
    );
    db.tables.department.push(
      { id: "dep-a", companyId: CO, branchId: "br-a", name: "A", deletedAt: null },
      { id: "dep-a2", companyId: CO, branchId: "br-a", name: "A2", deletedAt: null },
      { id: "dep-b", companyId: CO, branchId: "br-b", name: "B", deletedAt: null },
    );
    db.employee.update({
      where: { id: "e-emp" },
      data: { branchId: "br-a", departmentId: "dep-a", country: "SA" },
    });
    db.employee.update({
      where: { id: "e-emp2" },
      data: { branchId: "br-b", departmentId: "dep-b", country: "EG" },
    });
  }

  it("attendance update for a colleague is blocked by OWN attendance scope", async () => {
    member("emp").customPermissions = ["people.correct_attendance"];
    db.tables.attendance.push({
      id: "at-2", companyId: CO, employeeId: "e-emp2", date: new Date("2026-12-01"),
      checkOut: null, workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0,
    });
    const access = await authz.load("emp");
    const attendance = new AttendanceService(db as any, {} as any, audit as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.correct_attendance"] };
    await expect(
      attendance.update("at-2", { notes: "edited" } as any, CO, caller, access),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.tables.attendance.find((a) => a.id === "at-2")?.notes).toBeUndefined();
  });

  it("self-service check-out refuses another employee's employeeId", async () => {
    const access = await authz.load("emp");
    const attendance = new AttendanceService(db as any, {} as any, audit as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view"] };
    await expect(
      attendance.selfCheckOut(CO, caller, { employeeId: "e-emp2" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("leave approval for a colleague is blocked by OWN leave scope", async () => {
    db.tables.leaveRequest.push({
      id: "lr-2", companyId: CO, employeeId: "e-emp2", type: "ANNUAL",
      startDate: new Date("2026-12-10"), endDate: new Date("2026-12-10"),
      status: "PENDING", reason: "x",
    });
    const access = await authz.load("emp");
    const leave = new LeaveRequestsService(db as any, {} as any, audit as any, {} as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.view", "people.approve_leave"] };
    await expect(
      leave.update("lr-2", { status: "APPROVED" } as any, "emp", CO, access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("leave balance writes for a colleague are blocked by OWN leave scope", async () => {
    db.tables.employeeLeaveBalance.push({
      id: "bal-2", companyId: CO, employeeId: "e-emp2",
      leaveType: "ANNUAL", year: 2026, allocated: 2100, used: 0, pending: 0,
    });
    const access = await authz.load("emp");
    const balances = new LeaveBalancesService(db as any, audit as any, {} as any, scopeService);
    await expect(
      balances.upsert(
        { employeeId: "e-emp2", companyId: CO, leaveType: "ANNUAL", year: 2026, allocated: 1000 } as any,
        CO, access,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(balances.remove("bal-2", CO, access)).rejects.toMatchObject({ status: 404 });
  });

  it("attendance correction decisions for a colleague are blocked by OWN attendance scope", async () => {
    db.tables.attendanceCorrection.push({
      id: "ac-2", companyId: CO, employeeId: "e-emp2", date: new Date("2026-12-01"),
      requestedCheckIn: new Date("2026-12-01T09:00:00Z"),
      requestedCheckOut: new Date("2026-12-01T17:00:00Z"),
      reason: "missing punch", requestedById: "emp2", status: "PENDING",
    });
    const access = await authz.load("emp");
    const corrections = new AttendanceCorrectionsService(
      db as any, audit as any, {} as any, {} as any, scopeService,
    );
    await expect(
      corrections.decide(CO, "emp", "ac-2", "APPROVED", undefined, access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("overtime decisions for a colleague are blocked by OWN attendance scope", async () => {
    db.tables.overtimeRequest.push({
      id: "ot-2", companyId: CO, employeeId: "e-emp2", status: "PENDING_PREAPPROVAL",
      requestedMinutes: 60, policySnapshot: {},
    });
    const access = await authz.load("emp");
    const overtime = new OvertimeService(db as any, audit as any, {} as any, {} as any, scopeService);
    const caller = { id: "emp", userId: "emp", companyId: CO, permissions: ["people.approve_overtime"] };
    await expect(
      overtime.preapprove(CO, "emp", ["people.approve_overtime"], "ot-2", {}, access),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      overtime.finalize(CO, "emp", ["people.approve_overtime"], "ot-2", {}, access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("employee reassignment across branches is blocked by BRANCH scope", async () => {
    orgSetup();
    const access = scopedAccess("emp", { "people.employees": "BRANCH" });
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    await expect(
      employees.update("e-emp", { branchId: "br-b" } as any, CO, "emp", access),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      employees.update("e-emp", { departmentId: "dep-b" } as any, CO, "emp", access),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      employees.update("e-emp", { country: "EG" } as any, CO, "emp", access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("employee reassignment within the branch and department is allowed by BRANCH scope", async () => {
    orgSetup();
    const access = scopedAccess("emp", { "people.employees": "BRANCH" });
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    const result = await employees.update(
      "e-emp", { departmentId: "dep-a2" } as any, CO, "emp", access,
    );
    expect(result.departmentId).toBe("dep-a2");
    expect(result.branchId).toBe("br-a");
  });

  it("employee updates across companies are rejected before scope can apply", async () => {
    db.tables.employee.push({
      id: "e-outsider-2", userId: "outsider2", companyId: "co-b",
      employeeNumber: "N-OUT2", deletedAt: null,
    });
    const access = scopedAccess("emp", { "people.employees": "COMPANY" });
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    await expect(
      employees.update("e-outsider-2", { jobTitle: "Hack" } as any, CO, "emp", access),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("new hires into another branch are blocked by BRANCH scope and allowed inside it", async () => {
    orgSetup();
    db.tables.user.push({
      id: "newhire", email: "newhire@a.test", name: "New", deletedAt: null, passwordHash: "x",
    });
    db.tables.companyMembership.push({
      id: "m-newhire", userId: "newhire", companyId: CO, role: "EMPLOYEE", status: "ACTIVE",
      customPermissions: [], portalAccess: null, portalSubRoles: null,
    });
    const access = scopedAccess("emp", { "people.employees": "BRANCH" });
    const employees = new EmployeesService(db as any, audit as any, {} as any, undefined, scopeService);
    await expect(
      employees.create(
        { userId: "newhire", companyId: CO, employeeNumber: "N-NEW", jobTitle: "Clerk", branchId: "br-b", departmentId: "dep-b" } as any,
        CO, "emp", undefined, access,
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.tables.employee.find((e) => e.userId === "newhire")).toBeUndefined();

    // A second account for the allowed in-branch path.
    db.tables.user.push({
      id: "newhire2", email: "newhire2@a.test", name: "New2", deletedAt: null, passwordHash: "x",
    });
    db.tables.companyMembership.push({
      id: "m-newhire2", userId: "newhire2", companyId: CO, role: "EMPLOYEE", status: "ACTIVE",
      customPermissions: [], portalAccess: null, portalSubRoles: null,
    });
    const created = await employees.create(
      { userId: "newhire2", companyId: CO, employeeNumber: "N-NEW2", jobTitle: "Clerk", branchId: "br-a", departmentId: "dep-a" } as any,
      CO, "emp", undefined, access,
    );
    expect(created.branchId).toBe("br-a");
    expect(created.departmentId).toBe("dep-a");
  });
});
