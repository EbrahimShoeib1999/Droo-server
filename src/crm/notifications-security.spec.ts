import { BadRequestException, NotFoundException } from "@nestjs/common";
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
      // Membership check is scoped to the CALLER's company
      expect(prisma.companyMembership.findFirst).toHaveBeenCalledWith({
        where: { companyId: companyA, userId: targetUserA, status: "ACTIVE" },
      });
    });

    it("DENIES company A reading a company B user (cross-tenant disclosure)", async () => {
      const prisma = makePrisma();
      // Target is an ACTIVE member of company B only — findFirst scoped to
      // caller company A must return null.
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
      // findFirst filters status: "ACTIVE" — an inactive membership yields null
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

      // Response contract preserved: { admins: [{ id, email, name, role }] }.
      // role carries the authoritative RoleSlug enum value (uppercase).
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
      // Must NOT query the User model with tenant/role fields (F-03 root cause)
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

    it("returns an empty list when the company has no active admins (role/active filtering)", async () => {
      const prisma = makePrisma();
      prisma.companyMembership.findFirst.mockResolvedValue(actorMembership);
      // findMany filters role + ACTIVE + non-deleted user — employees/inactive
      // memberships never reach the result set.
      prisma.companyMembership.findMany.mockResolvedValue([]);
      const service = new NotificationsService(prisma);

      const res = await service.getAdmins(companyA, callerUser);
      expect(res.admins).toEqual([]);
    });
  });
});
