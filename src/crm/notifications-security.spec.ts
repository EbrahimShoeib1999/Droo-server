import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { NotificationsService } from "./notifications.service";

/**
 * Gate A / F-02 & F-03 — caller-tenant enforcement for the WP-10 notification
 * migration endpoints.
 *
 * F-02: getUserInfo must be bound to the CALLER's authenticated company;
 *       a client-supplied companyId is never an authorization source.
 * F-03: getAdmins must query CompanyMembership (roles/tenant live there),
 *       never the nonexistent User.companyId / User.role fields.
 *
 * Unit-level (mocked Prisma). Runtime/e2e execution status is recorded in the
 * canonical audit report (Jest ESM/CJS infrastructure blocker, Gate D1).
 */
describe("NotificationsService — Gate A / F-02 & F-03 (caller-tenant enforcement)", () => {
  const companyA = "company-aaa-111";
  const companyB = "company-bbb-222";
  const callerUser = "user-caller-a";
  const targetUserA = "user-target-a";
  const targetUserB = "user-target-b";

  const makePrisma = () =>
    ({
      companyMembership: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
      },
      appNotification: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
    }) as any;

  describe("getUserInfo (F-02)", () => {
    it("allows a same-company ACTIVE target lookup", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue({
        companyId: companyA,
        userId: targetUserA,
        status: "ACTIVE",
      });
      prisma.user.findUnique.mockResolvedValue({
        id: targetUserA,
        email: "a@example.com",
        name: "User A",
      });
      const service = new NotificationsService(prisma);

      const res = await service.getUserInfo(targetUserA, companyA);

      expect(res.user).toEqual({ id: targetUserA, email: "a@example.com", name: "User A" });
      expect(prisma.companyMembership.findFirst).toHaveBeenCalledWith({
        where: { companyId: companyA, userId: targetUserA, status: "ACTIVE" },
      });
    });

    it("DENIES company A reading a company B user (cross-tenant disclosure)", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma);

      await expect(service.getUserInfo(targetUserB, companyA)).rejects.toThrow(
        "Target user does not belong to your company"
      );
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it("DENIES a client-supplied companyId that differs from the caller's company", async () => {
      const prisma = makePrisma();
      const service = new NotificationsService(prisma);

      await expect(
        service.getUserInfo(targetUserB, companyA, companyB)
      ).rejects.toThrow("companyId does not match your company context");
      expect(prisma.companyMembership.findFirst).not.toHaveBeenCalled();
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it("accepts a client-supplied companyId equal to the caller's company", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue({ status: "ACTIVE" });
      prisma.user.findUnique.mockResolvedValue({ id: targetUserA, email: "a@example.com", name: "User A" });
      const service = new NotificationsService(prisma);

      const res = await service.getUserInfo(targetUserA, companyA, companyA);
      expect(res.user.id).toBe(targetUserA);
    });

    it("DENIES when the caller has no company context", async () => {
      const prisma = makePrisma();
      const service = new NotificationsService(prisma);

      await expect(service.getUserInfo(targetUserA, undefined)).rejects.toThrow(
        "Company context not found for caller"
      );
    });

    it("DENIES an inactive membership target", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma);

      await expect(service.getUserInfo(targetUserA, companyA)).rejects.toThrow(
        BadRequestException
      );
    });

    it("handles a nonexistent target user safely after membership passes", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue({ status: "ACTIVE" });
      prisma.user.findUnique.mockResolvedValue(null);
      const service = new NotificationsService(prisma);

      await expect(service.getUserInfo("ghost-user", companyA)).rejects.toThrow(
        NotFoundException
      );
    });

    it("rejects a missing target userId", async () => {
      const prisma = makePrisma();
      const service = new NotificationsService(prisma);

      await expect(service.getUserInfo("", companyA)).rejects.toThrow(
        "Target userId is required"
      );
    });
  });

  describe("getAdmins (F-03)", () => {
    const actorMembership = { companyId: companyA, userId: callerUser, status: "ACTIVE" };

    it("returns admin/super_admin ACTIVE members via CompanyMembership with minimal user fields", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(actorMembership);
      prisma.companyMembership.findMany.mockResolvedValue([
        { role: "ADMIN", user: { id: "u-1", email: "admin@example.com", name: "Admin" } },
        { role: "SUPER_ADMIN", user: { id: "u-2", email: "owner@example.com", name: "Owner" } },
      ]);
      const service = new NotificationsService(prisma);

      const res = await service.getAdmins(companyA, callerUser);

      expect(res.admins).toEqual([
        { id: "u-1", email: "admin@example.com", name: "Admin", role: "ADMIN" },
        { id: "u-2", email: "owner@example.com", name: "Owner", role: "SUPER_ADMIN" },
      ]);
      expect(prisma.companyMembership.findMany).toHaveBeenCalledWith({
        where: {
          companyId: companyA,
          role: { in: ["ADMIN", "SUPER_ADMIN"] },
          status: "ACTIVE",
          user: { deletedAt: null },
        },
        include: { user: { select: { id: true, email: true, name: true } } },
      });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it("DENIES a client-supplied companyId different from the caller's company", async () => {
      const prisma = makePrisma();
      const service = new NotificationsService(prisma);

      await expect(service.getAdmins(companyA, callerUser, companyB)).rejects.toThrow(
        "companyId does not match your company context"
      );
      expect(prisma.companyMembership.findMany).not.toHaveBeenCalled();
    });

    it("DENIES an actor who is not an ACTIVE member of the caller's company", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma);

      await expect(service.getAdmins(companyA, "outsider")).rejects.toThrow(
        "You do not belong to this company"
      );
      expect(prisma.companyMembership.findMany).not.toHaveBeenCalled();
    });

    it("DENIES when the caller has no company context", async () => {
      const prisma = makePrisma();
      const service = new NotificationsService(prisma);

      await expect(service.getAdmins(undefined, callerUser)).rejects.toThrow(
        "Company context not found for caller"
      );
    });

    it("returns an empty list when the company has no active admins", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(actorMembership);
      prisma.companyMembership.findMany.mockResolvedValue([]);
      const service = new NotificationsService(prisma);

      const res = await service.getAdmins(companyA, callerUser);
      expect(res.admins).toEqual([]);
    });
  });
});

describe("NotificationsService — Core Operations: User Isolation & RBAC", () => {
  const companyA = "company-aaa-111";
  const companyB = "company-bbb-222";
  const userA1 = "user-a1";
  const userA2 = "user-a2";
  const userB1 = "user-b1";
  const notifIdA2 = "notif-a2";

  const makePrisma = () => ({
    // one notifications table since 20261217400000_one_notifications_table
    appNotification: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    companyMembership: { findFirst: jest.fn() },
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("findAll — strict user isolation", () => {
    it("returns only notifications for the authenticated user", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findMany.mockResolvedValue([
        { id: notifIdA2, companyId: companyA, userId: userA2, type: "ASSIGNMENT", title: "Task", body: "Do it", read: false, createdAt: new Date(), updatedAt: new Date() },
      ]);
      const service = new NotificationsService(prisma as any);

      const result = await service.findAll(companyA, userA2);

      expect(result.items).toHaveLength(1);
      expect(result.items[0].userId).toBe(userA2);
      expect(prisma.appNotification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ companyId: companyA, userId: userA2 }),
        }),
      );
    });

    it("does not leak other users notifications in same company", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findMany.mockResolvedValue([]);
      const service = new NotificationsService(prisma as any);

      await service.findAll(companyA, userA1);

      expect(prisma.appNotification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ companyId: companyA, userId: userA1 }),
        }),
      );
    });

    it("does not leak notifications from other companies", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findMany.mockResolvedValue([]);
      const service = new NotificationsService(prisma as any);

      await service.findAll(companyA, userA1);

      expect(prisma.appNotification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ companyId: companyA }) })
      );
    });
  });

  describe("getUnreadCount — user isolation", () => {
    it("returns count only for the authenticated user", async () => {
      const prisma = makePrisma();
      prisma.appNotification.count.mockResolvedValue(3);
      const service = new NotificationsService(prisma as any);

      const result = await service.getUnreadCount(companyA, userA1);

      expect(result.count).toBe(3);
      expect(prisma.appNotification.count).toHaveBeenCalledWith({
        where: expect.objectContaining({ companyId: companyA, userId: userA1, isRead: false }),
      });
    });
  });

  describe("create — RBAC & tenant validation", () => {
    it("allows admin to create notification for another user in same company", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst
        .mockResolvedValueOnce({ companyId: companyA, userId: userA2, status: "ACTIVE" })
        .mockResolvedValueOnce({ companyId: companyA, userId: userA1, status: "ACTIVE", role: "ADMIN" });
      prisma.appNotification.create.mockResolvedValue({
        id: "new-n", companyId: companyA, userId: userA2, type: "GENERAL", title: "Hi", body: "Test", read: false, createdAt: new Date(), updatedAt: new Date(),
      });
      const service = new NotificationsService(prisma as any);

      const result = await service.create({ userId: userA2, title: "Hi", body: "Test" }, companyA, userA1);

      expect(result.userId).toBe(userA2);
    });

    it("allows manager to create notification for another user in same company", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst
        .mockResolvedValueOnce({ companyId: companyA, userId: userA2, status: "ACTIVE" })
        .mockResolvedValueOnce({ companyId: companyA, userId: userA1, status: "ACTIVE", role: "MANAGER" });
      prisma.appNotification.create.mockResolvedValue({
        id: "new-n", companyId: companyA, userId: userA2, type: "GENERAL", title: "Hi", body: "Test", read: false, createdAt: new Date(), updatedAt: new Date(),
      });
      const service = new NotificationsService(prisma as any);

      const result = await service.create({ userId: userA2, title: "Hi", body: "Test" }, companyA, userA1);

      expect(result.userId).toBe(userA2);
    });

    it("DENIES create by employee (insufficient role)", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst
        .mockResolvedValueOnce({ companyId: companyA, userId: userA2, status: "ACTIVE" })
        .mockResolvedValueOnce({ companyId: companyA, userId: userA1, status: "ACTIVE", role: "EMPLOYEE" });
      const service = new NotificationsService(prisma as any);

      await expect(service.create({ userId: userA2, title: "Hi", body: "Test" }, companyA, userA1))
        .rejects.toThrow("Insufficient permissions to create notifications");
    });

    it("DENIES create for user in another company", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma as any);

      await expect(service.create({ userId: userB1, title: "Hi", body: "Test" }, companyA, userA1))
        .rejects.toThrow("Target user does not belong to your company");
    });

    it("DENIES create when actor not in company", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst
        .mockResolvedValueOnce({ companyId: companyA, userId: userA2, status: "ACTIVE" })
        .mockResolvedValueOnce(null);
      const service = new NotificationsService(prisma as any);

      await expect(service.create({ userId: userA2, title: "Hi", body: "Test" }, companyA, userB1))
        .rejects.toThrow("Insufficient permissions to create notifications");
    });
  });

  describe("markAsRead — ownership enforcement", () => {
    it("allows owner to mark notification as read", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findFirst.mockResolvedValue({ id: notifIdA2, companyId: companyA, userId: userA2 });
      prisma.appNotification.update.mockResolvedValue({ id: notifIdA2, companyId: companyA, userId: userA2, type: "GENERAL", title: "Hi", body: "Test", isRead: true, readAt: new Date(), createdAt: new Date(), updatedAt: new Date() });
      const service = new NotificationsService(prisma as any);

      const result = await service.markAsRead(notifIdA2, companyA, userA2);

      expect(result.isRead).toBe(true);
    });

    it("DENIES markAsRead by different user in same company", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma as any);

      await expect(service.markAsRead(notifIdA2, companyA, userA1)).rejects.toThrow("Notification not found");
    });

    it("DENIES markAsRead by user from another company", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma as any);

      await expect(service.markAsRead(notifIdA2, companyA, userB1)).rejects.toThrow("Notification not found");
    });
  });

  describe("markAllAsRead — user isolation", () => {
    it("marks only the authenticated users notifications as read", async () => {
      const prisma = makePrisma();
      prisma.appNotification.updateMany.mockResolvedValue({ count: 5 });
      const service = new NotificationsService(prisma as any);

      const result = await service.markAllAsRead(companyA, userA1);

      expect(result.count).toBe(5);
      expect(prisma.appNotification.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ companyId: companyA, userId: userA1, isRead: false }),
        data: expect.objectContaining({ isRead: true }),
      });
    });
  });

  describe("remove — ownership enforcement", () => {
    it("allows owner to delete notification", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findFirst.mockResolvedValue({ id: notifIdA2, companyId: companyA, userId: userA2 });
      prisma.appNotification.delete.mockResolvedValue({});
      const service = new NotificationsService(prisma as any);

      const result = await service.remove(notifIdA2, companyA, userA2);

      expect(result.removed).toBe(true);
    });

    it("DENIES remove by different user in same company", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma as any);

      await expect(service.remove(notifIdA2, companyA, userA1)).rejects.toThrow("Notification not found");
    });

    it("DENIES remove by user from another company", async () => {
      const prisma = makePrisma();
      prisma.appNotification.findFirst.mockResolvedValue(null);
      const service = new NotificationsService(prisma as any);

      await expect(service.remove(notifIdA2, companyA, userB1)).rejects.toThrow("Notification not found");
    });
  });
});
