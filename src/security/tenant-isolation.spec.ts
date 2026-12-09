import { ForbiddenException } from "@nestjs/common";
import { NotificationsService } from "../notifications/notifications.service.js";
import { NotificationsController } from "../notifications/notifications.controller.js";
import { MeetingsService } from "../meetings/meetings.service.js";
import { MeetingsController } from "../meetings/meetings.controller.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";

/**
 * Regression: a Platform Admin JWT has `companyId: undefined`. Previously the
 * notifications/meetings controllers used only JwtAuthGuard, so `undefined`
 * reached Prisma and silently removed the tenant filter (cross-tenant leak).
 * These tests lock in the fix at both the guard and service layers.
 */
describe("tenant isolation (notifications/meetings)", () => {
  it("NotificationsController applies JwtAuthGuard + PermissionsGuard", () => {
    const guards = Reflect.getMetadata("__guards__", NotificationsController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PermissionsGuard);
  });

  it("MeetingsController applies JwtAuthGuard + PermissionsGuard", () => {
    const guards = Reflect.getMetadata("__guards__", MeetingsController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PermissionsGuard);
  });

  describe("NotificationsService rejects undefined companyId", () => {
    const prisma: any = {
      appNotification: {
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      notificationPreference: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
      },
    };
    const service = new NotificationsService(prisma);

    it("listForUser throws and never queries Prisma", async () => {
      await expect(
        service.listForUser(undefined as any, "u1"),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.appNotification.findMany).not.toHaveBeenCalled();
    });

    it("getUnreadCount throws", async () => {
      await expect(service.getUnreadCount(undefined as any, "u1")).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.appNotification.count).not.toHaveBeenCalled();
    });

    it("markAllRead throws", async () => {
      await expect(service.markAllRead(undefined as any, "u1")).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.appNotification.updateMany).not.toHaveBeenCalled();
    });

    it("getPreferences throws", async () => {
      await expect(service.getPreferences(undefined as any, "u1")).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.notificationPreference.findUnique).not.toHaveBeenCalled();
    });
  });

  describe("MeetingsService rejects undefined companyId", () => {
    const prisma: any = {
      meeting: {
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    const audit: any = { log: jest.fn() };
    const notifications: any = { create: jest.fn() };
    const service = new MeetingsService(prisma, audit, notifications);

    it("list throws and never queries Prisma", async () => {
      await expect(service.list(undefined as any)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.meeting.findMany).not.toHaveBeenCalled();
    });

    it("getById throws", async () => {
      await expect(service.getById(undefined as any, "m1")).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.meeting.findFirst).not.toHaveBeenCalled();
    });
  });
});