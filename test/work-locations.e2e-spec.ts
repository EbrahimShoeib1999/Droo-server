import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app-setup";
import { PrismaService } from "../src/common/prisma.service";
import { loadEnv } from "../src/config/env";

const describeSafe = loadEnv().NODE_ENV === "production" ? describe.skip : describe;

describeSafe("Work Locations & Employee Work Configuration (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString(36);
  const password = "WorkLoc123!";

  const email = `wl-admin-${suffix}@darrow.test`;
  const emailMember = `wl-member-${suffix}@darrow.test`;
  const emailOther = `wl-other-${suffix}@darrow.test`;

  let token: string;
  let tokenMember: string;
  let tokenOther: string;
  let userId: string;
  let userIdMember: string;
  let userIdOther: string;
  let companyId: string;
  let otherCompanyId: string;
  let employeeId: string;
  let otherEmployeeId: string;
  let locationId: string;
  let otherLocationId: string;

  async function registerAndLogin(e: string, companyName: string) {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({ email: e, password, name: "WL User", companyName });
    expect(reg.status).toBe(201);
    const login = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: e, password });
    expect(login.status).toBe(200);
    return { token: login.body.data.accessToken, userId: login.body.data.user.id, companyId: login.body.data.user.companyId };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const admin = await registerAndLogin(email, `WL Co ${suffix}`);
    token = admin.token; userId = admin.userId; companyId = admin.companyId;
    await prisma.companyMembership.update({ where: { userId }, data: { role: "ADMIN" } });
    token = (await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password })).body.data.accessToken;

    const member = await registerAndLogin(emailMember, `WL Co ${suffix}`);
    tokenMember = member.token; userIdMember = member.userId;
    await prisma.companyMembership.update({ where: { userId: userIdMember }, data: { role: "EMPLOYEE" } });
    tokenMember = (await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: emailMember, password })).body.data.accessToken;

    const other = await registerAndLogin(emailOther, `WL Other ${suffix}`);
    tokenOther = other.token; userIdOther = other.userId; otherCompanyId = other.companyId;
    await prisma.companyMembership.update({ where: { userId: userIdOther }, data: { role: "ADMIN" } });
    tokenOther = (await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email: emailOther, password })).body.data.accessToken;

    const emp = await prisma.employee.create({
      data: { userId, companyId, employeeNumber: `EMP-WL-${suffix}`, jobTitle: "Eng", jobTitleAr: "م", joiningDate: new Date(), salary: 1000000, currency: "SAR" },
    });
    employeeId = emp.id;

    const otherEmp = await prisma.employee.create({
      data: { userId: userIdOther, companyId: otherCompanyId, employeeNumber: `EMP-WLO-${suffix}`, jobTitle: "Eng", jobTitleAr: "م", joiningDate: new Date(), salary: 1000000, currency: "SAR" },
    });
    otherEmployeeId = otherEmp.id;
  });

  afterAll(async () => {
    for (const cid of [companyId, otherCompanyId]) {
      if (!cid) continue;
      await prisma.employeeWorkLocation.deleteMany({ where: { companyId: cid } });
      await prisma.workLocation.deleteMany({ where: { companyId: cid } });
      await prisma.employee.deleteMany({ where: { companyId: cid } });
    }
    await prisma.companyMembership.deleteMany({ where: { userId: { in: [userId, userIdMember, userIdOther] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, userIdMember, userIdOther] } } });
    await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
    await app.close();
  });

  it("creates, lists, gets and updates a work location", async () => {
    const create = await request(app.getHttpServer())
      .post("/api/v1/hr/work-locations")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: `HQ ${suffix}`, lat: 24.7, lng: 46.6, radiusMeters: 200 });
    expect(create.status).toBe(201);
    locationId = create.body.data.id;
    expect(create.body.data.companyId).toBe(companyId);

    const list = await request(app.getHttpServer())
      .get("/api/v1/hr/work-locations?search=HQ")
      .set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.data.records.some((r: any) => r.id === locationId)).toBe(true);

    const get = await request(app.getHttpServer())
      .get(`/api/v1/hr/work-locations/${locationId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(get.status).toBe(200);
    expect(get.body.data.id).toBe(locationId);

    const upd = await request(app.getHttpServer())
      .put(`/api/v1/hr/work-locations/${locationId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: `HQ Renamed ${suffix}`, isActive: false });
    expect(upd.status).toBe(200);
    expect(upd.body.data.isActive).toBe(false);
  });

  it("rejects non-positive radius", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/hr/work-locations")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Bad", lat: 1, lng: 1, radiusMeters: 0 });
    expect(res.status).toBe(400);
  });

  it("assigns, lists and unassigns employees to a location", async () => {
    const assign = await request(app.getHttpServer())
      .post(`/api/v1/hr/work-locations/${locationId}/employees/${employeeId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(assign.status).toBe(201);

    const list = await request(app.getHttpServer())
      .get(`/api/v1/hr/work-locations/${locationId}/employees`)
      .set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.data.some((r: any) => r.employeeId === employeeId)).toBe(true);

    const unassign = await request(app.getHttpServer())
      .delete(`/api/v1/hr/work-locations/${locationId}/employees/${employeeId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(unassign.status).toBe(200);
  });

  it("reads and updates employee work configuration", async () => {
    const read = await request(app.getHttpServer())
      .get(`/api/v1/hr/employees/${employeeId}/work-config`)
      .set("Authorization", `Bearer ${token}`);
    expect(read.status).toBe(200);
    expect(read.body.data.employeeId).toBe(employeeId);

    const upd = await request(app.getHttpServer())
      .put(`/api/v1/hr/employees/${employeeId}/work-config`)
      .set("Authorization", `Bearer ${token}`)
      .send({ attendanceCheckMode: "GEOFENCE", allowRemoteTimer: true, workType: "field", workLocationIds: [locationId] });
    expect(upd.status).toBe(200);
    expect(upd.body.data.attendanceCheckMode).toBe("GEOFENCE");
    expect(upd.body.data.workLocationIds).toContain(locationId);

    const persist = await prisma.employee.findUnique({ where: { id: employeeId } });
    expect(persist?.allowRemoteTimer).toBe(true);
  });

  it("blocks a non-manager from creating a work location (RBAC)", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/hr/work-locations")
      .set("Authorization", `Bearer ${tokenMember}`)
      .send({ name: "Nope", lat: 1, lng: 1 });
    expect(res.status).toBe(403);
  });

  it("prevents cross-company access to a work location", async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/hr/work-locations/${locationId}`)
      .set("Authorization", `Bearer ${tokenOther}`);
    expect(res.status).toBe(404);
  });

  it("rejects assigning an employee to a location of another company", async () => {
    // Other company's admin creates their own location.
    const otherLoc = await request(app.getHttpServer())
      .post("/api/v1/hr/work-locations")
      .set("Authorization", `Bearer ${tokenOther}`)
      .send({ name: `Other HQ ${suffix}`, lat: 1, lng: 1 });
    expect(otherLoc.status).toBe(201);
    otherLocationId = otherLoc.body.data.id;

    // Our admin tries to assign OUR employee to the OTHER company's location.
    const res = await request(app.getHttpServer())
      .post(`/api/v1/hr/work-locations/${otherLocationId}/employees/${employeeId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it("rejects work config referencing a cross-company location", async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/v1/hr/employees/${employeeId}/work-config`)
      .set("Authorization", `Bearer ${token}`)
      .send({ workLocationIds: [otherLocationId] });
    expect(res.status).toBe(404);
  });

  it("soft-deletes a work location", async () => {
    const res = await request(app.getHttpServer())
      .delete(`/api/v1/hr/work-locations/${locationId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    const gone = await prisma.workLocation.findFirst({ where: { id: locationId } });
    expect(gone?.deletedAt).toBeTruthy();
  });
});
