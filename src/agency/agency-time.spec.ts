import "reflect-metadata";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AgencyTimeService } from "./agency-time.service.js";
import { AgencyTimeController } from "./agency-time.controller.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";

const decimal = (value: string | number) => new Prisma.Decimal(value);

function makePrisma() {
  return {
    mktTimeEntry: {
      findMany: jest.fn(),
      count: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    companyMembership: { findFirst: jest.fn() },
    // The summary puts a name next to every id, so it reads the users too.
    user: { findMany: jest.fn() },
    project: { findFirst: jest.fn() },
    departmentTask: { findFirst: jest.fn() },
    mktContentItem: { findFirst: jest.fn() },
  } as any;
}

function makeService(prisma: any) {
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  return { service: new AgencyTimeService(prisma, audit as any), audit };
}

describe("AgencyTimeService — logged time", () => {
  beforeEach(() => jest.clearAllMocks());

  it("derives the minutes from the start and end times", async () => {
    const prisma = makePrisma();
    prisma.companyMembership.findFirst.mockResolvedValue({ id: "m-1" });
    prisma.project.findFirst.mockResolvedValue({ id: "prj-1" });
    prisma.mktTimeEntry.create.mockImplementation(async ({ data }: any) => ({
      id: "t-1",
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const { service, audit } = makeService(prisma);

    const entry = await service.create("company-a", "user-a", {
      projectId: "prj-1",
      startedAt: "2026-02-01T09:00:00.000Z",
      endedAt: "2026-02-01T11:30:00.000Z",
      hourlyRate: 120,
    });

    expect(entry.minutes).toBe(150);
    expect(entry.hours).toBe("2.50");
    expect(entry.billableAmount).toBe("300.00");
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_TIME_LOGGED" }),
    );
  });

  it("refuses an end time before the start time", async () => {
    const prisma = makePrisma();
    prisma.companyMembership.findFirst.mockResolvedValue({ id: "m-1" });
    const { service } = makeService(prisma);

    await expect(
      service.create("company-a", "user-a", {
        startedAt: "2026-02-01T11:00:00.000Z",
        endedAt: "2026-02-01T09:00:00.000Z",
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses time for someone who is not an active member", async () => {
    const prisma = makePrisma();
    prisma.companyMembership.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(
      service.create("company-a", "user-a", { userId: "outsider", startedAt: "2026-02-01T09:00:00.000Z" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("refuses a project from another company", async () => {
    const prisma = makePrisma();
    prisma.companyMembership.findFirst.mockResolvedValue({ id: "m-1" });
    prisma.project.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(
      service.create("company-a", "user-a", {
        projectId: "prj-x",
        startedAt: "2026-02-01T09:00:00.000Z",
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("keeps one running timer per person", async () => {
    const prisma = makePrisma();
    prisma.companyMembership.findFirst.mockResolvedValue({ id: "m-1" });
    prisma.mktTimeEntry.findFirst.mockResolvedValue({ id: "t-open", endedAt: null });
    const { service } = makeService(prisma);

    await expect(service.startTimer("company-a", "user-a", {})).rejects.toThrow(
      ConflictException,
    );
  });

  it("stops a running timer and books the elapsed minutes", async () => {
    const prisma = makePrisma();
    const startedAt = new Date(Date.now() - 90 * 60 * 1000);
    prisma.mktTimeEntry.findFirst.mockResolvedValue({
      id: "t-open",
      companyId: "company-a",
      startedAt,
      endedAt: null,
      minutes: 0,
      currency: "SAR",
    });
    prisma.mktTimeEntry.update.mockImplementation(async ({ data }: any) => ({
      id: "t-open",
      companyId: "company-a",
      startedAt,
      currency: "SAR",
      ...data,
    }));
    const { service, audit } = makeService(prisma);

    const entry = await service.stopTimer("company-a", "user-a", "t-open");

    expect(entry.minutes).toBe(90);
    expect(entry.running).toBe(false);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "MKT_TIMER_STOPPED" }),
    );
  });

  it("refuses to stop a timer twice", async () => {
    const prisma = makePrisma();
    prisma.mktTimeEntry.findFirst.mockResolvedValue({
      id: "t-1",
      companyId: "company-a",
      startedAt: new Date(),
      endedAt: new Date(),
      minutes: 30,
    });
    const { service } = makeService(prisma);

    await expect(service.stopTimer("company-a", "user-a", "t-1")).rejects.toThrow(
      ConflictException,
    );
  });

  it("refuses a timer from another company", async () => {
    const prisma = makePrisma();
    prisma.mktTimeEntry.findFirst.mockResolvedValue(null);
    const { service } = makeService(prisma);

    await expect(service.stopTimer("company-a", "user-a", "t-x")).rejects.toThrow(
      NotFoundException,
    );
  });

  it("adds up billable and non-billable time per person", async () => {
    const prisma = makePrisma();
    prisma.mktTimeEntry.findMany.mockResolvedValue([
      { userId: "u1", minutes: 120, billable: true, hourlyRate: decimal("100.00"), currency: "SAR" },
      { userId: "u1", minutes: 60, billable: false, hourlyRate: null, currency: "SAR" },
      { userId: "u2", minutes: 30, billable: true, hourlyRate: decimal("80.00"), currency: "SAR" },
    ]);
    prisma.user.findMany.mockResolvedValue([
      { id: "u1", name: "سارة", email: "sara@test.com" },
      { id: "u2", name: null, email: "khaled@test.com" },
    ]);
    const { service } = makeService(prisma);

    const summary = await service.summary("company-a", {});

    const sara = summary.items.find((item) => item.userId === "u1");
    expect(sara).toMatchObject({
      hours: "3.00",
      billableHours: "2.00",
      billableAmount: "200.00",
    });
    expect(summary.totalHours).toBe("3.50");
    // A row belongs to a person: the name travels with the id, never a bare id.
    expect(sara).toMatchObject({ userName: "سارة" });
    expect(summary.items.find((item) => item.userId === "u2")).toMatchObject({
      userName: "khaled@test.com",
    });
  });

  it("lists a page of time scoped to the company", async () => {
    const prisma = makePrisma();
    prisma.mktTimeEntry.findMany.mockResolvedValue([]);
    prisma.mktTimeEntry.count.mockResolvedValue(0);
    const { service } = makeService(prisma);

    const page = await service.list("company-a", { projectId: "prj-1" });

    expect(prisma.mktTimeEntry.findMany.mock.calls[0][0].where).toMatchObject({
      companyId: "company-a",
      projectId: "prj-1",
    });
    expect(page).toMatchObject({ total: 0, page: 1, limit: 20, totalMinutes: 0 });
  });
});

describe("AgencyTimeController — permission atoms", () => {
  const atoms = (handler: keyof AgencyTimeController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, AgencyTimeController.prototype[handler] as any);

  it("reads with marketing.view and writes with marketing.manage", () => {
    expect(atoms("list")).toEqual(["marketing.view"]);
    expect(atoms("summary")).toEqual(["marketing.view"]);
    expect(atoms("create")).toEqual(["marketing.manage"]);
    expect(atoms("startTimer")).toEqual(["marketing.manage"]);
    expect(atoms("stopTimer")).toEqual(["marketing.manage"]);
  });
});
