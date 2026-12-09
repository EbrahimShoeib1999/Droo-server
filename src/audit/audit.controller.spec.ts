import { BadRequestException } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator.js";
import { AuditController } from "./audit.controller.js";

/**
 * F-01: POST /audit must be gated to an admin-only permission and must never
 * trust client-supplied companyId/actorUserId. The checksum-locked permission
 * manifest has no `audit.manage` atom, so `company.manage` (admin-only) is the
 * correct gate.
 */
describe("AuditController - Permission Gates & Tenant Isolation (F-01)", () => {
  const methodPermissions = (methodName: keyof AuditController) => {
    const method = Object.getOwnPropertyDescriptor(
      AuditController.prototype,
      methodName,
    );
    return Reflect.getMetadata(PERMISSIONS_KEY, method?.value as any);
  };

  it("AuditController applies JwtAuthGuard + PermissionsGuard", () => {
    const guards = Reflect.getMetadata("__guards__", AuditController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PermissionsGuard);
  });

  describe("create endpoint permission gate", () => {
    it("requires the admin-only company.manage permission via PERMISSIONS_KEY", () => {
      expect(methodPermissions("create")).toEqual(["company.manage"]);
    });

    it("does not require a non-existent audit.manage atom", () => {
      expect(methodPermissions("create")).not.toContain("audit.manage");
    });
  });

  describe("getRecent endpoint permission gate", () => {
    it("requires company.view permission via PERMISSIONS_KEY", () => {
      expect(methodPermissions("getRecent")).toEqual(["company.view"]);
    });
  });

  describe("getCompanyLogs endpoint permission gate", () => {
    it("requires company.view permission via PERMISSIONS_KEY", () => {
      expect(methodPermissions("getCompanyLogs")).toEqual(["company.view"]);
    });
  });

  describe("tenant isolation - create rejects cross-company audit", () => {
    let mockAuditService: {
      assertActiveMembership: jest.Mock;
      record: jest.Mock;
    };
    let controller: AuditController;

    beforeEach(() => {
      mockAuditService = {
        assertActiveMembership: jest.fn().mockResolvedValue(undefined),
        record: jest.fn().mockResolvedValue({
          id: "audit-1",
          companyId: "company-a",
          actorUserId: "user-a",
          action: "CREATE",
          resourceType: "test",
          createdAt: new Date().toISOString(),
        }),
      };
      controller = new AuditController(mockAuditService as any);
    });

    it("throws when user has no companyId", async () => {
      const user = { id: "user-a", companyId: undefined };
      await expect(
        controller.create({ action: "TEST", resourceType: "test" }, user),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it("throws when user has no id", async () => {
      const user = { id: undefined, companyId: "company-a" };
      await expect(
        controller.create({ action: "TEST", resourceType: "test" }, user),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it("calls assertActiveMembership with user's companyId and id", async () => {
      const user = { id: "user-a", companyId: "company-a" };
      await controller.create({ action: "TEST", resourceType: "test" }, user);
      expect(mockAuditService.assertActiveMembership).toHaveBeenCalledWith(
        "company-a",
        "user-a",
      );
    });

    it("never uses client-supplied companyId or actorUserId", async () => {
      const user = { id: "user-a", companyId: "company-a" };
      const dto = {
        action: "TEST",
        resourceType: "test",
        companyId: "company-b",
        actorUserId: "user-b",
      } as any;
      await controller.create(dto, user);
      expect(mockAuditService.record).toHaveBeenCalledWith("company-a", "user-a", dto);
    });
  });

  describe("tenant isolation - getRecent scopes to user's company", () => {
    let mockAuditService: { getCompanyLogs: jest.Mock };
    let controller: AuditController;

    beforeEach(() => {
      mockAuditService = {
        getCompanyLogs: jest.fn().mockResolvedValue({ records: [], total: 0 }),
      };
      controller = new AuditController(mockAuditService as any);
    });

    it("throws when user has no companyId", async () => {
      const user = { id: "user-a", companyId: undefined };
      await expect(controller.getRecent(user, {})).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it("passes user's companyId to service", async () => {
      const user = { id: "user-a", companyId: "company-a" };
      await controller.getRecent(user, { limit: 10 });
      expect(mockAuditService.getCompanyLogs).toHaveBeenCalledWith(
        "company-a",
        expect.any(Object),
      );
    });
  });

  describe("tenant isolation - getCompanyLogs rejects cross-company access", () => {
    let mockAuditService: { getCompanyLogs: jest.Mock };
    let controller: AuditController;

    beforeEach(() => {
      mockAuditService = {
        getCompanyLogs: jest.fn().mockResolvedValue({ records: [], total: 0 }),
      };
      controller = new AuditController(mockAuditService as any);
    });

    it("throws when requested companyId differs from user's companyId", async () => {
      const user = { id: "user-a", companyId: "company-a" };
      await expect(
        controller.getCompanyLogs("company-b", user, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockAuditService.getCompanyLogs).not.toHaveBeenCalled();
    });

    it("allows access when companyId matches user's companyId", async () => {
      const user = { id: "user-a", companyId: "company-a" };
      await controller.getCompanyLogs("company-a", user, {});
      expect(mockAuditService.getCompanyLogs).toHaveBeenCalledWith(
        "company-a",
        expect.any(Object),
      );
    });
  });
});
