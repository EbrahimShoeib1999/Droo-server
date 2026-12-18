import "reflect-metadata";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator";
import { AttachmentsController } from "./attachments.controller";
import { ClientReportsController } from "./client-reports.controller";
import { NotificationsController } from "./notifications.controller";

/**
 * F-03 / F-04 / F-05 — every route on these controllers must carry the exact
 * per-atom permission metadata enforced by PermissionsGuard.
 */
function expectPermissions(
  controller: any,
  expected: Record<string, string>
): void {
  const proto = controller.prototype;
  for (const [method, permission] of Object.entries(expected)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, method);
    expect(descriptor).toBeDefined();
    expect(Reflect.getMetadata(PERMISSIONS_KEY, descriptor!.value)).toEqual([
      permission,
    ]);
  }
}

describe("CRM controller per-atom RBAC metadata", () => {
  describe("AttachmentsController (F-03)", () => {
    it("gates reads with crm.view", () => {
      expectPermissions(AttachmentsController, {
        findAll: "crm.view",
        getContent: "crm.view",
        findById: "crm.view",
      });
    });

    it("gates writes with crm.manage_contacts and deletes with crm.delete", () => {
      expectPermissions(AttachmentsController, {
        upload: "crm.manage_contacts",
        create: "crm.manage_contacts",
        update: "crm.manage_contacts",
        patch: "crm.manage_contacts",
        remove: "crm.delete",
      });
    });
  });

  describe("ClientReportsController (F-04)", () => {
    it("gates reads with crm.view", () => {
      expectPermissions(ClientReportsController, {
        findAll: "crm.view",
        findById: "crm.view",
      });
    });

    it("gates writes, approval and share-link management with crm.manage_contacts", () => {
      expectPermissions(ClientReportsController, {
        create: "crm.manage_contacts",
        update: "crm.manage_contacts",
        patch: "crm.manage_contacts",
        approve: "crm.manage_contacts",
        generateShareLink: "crm.manage_contacts",
        revokeShareLink: "crm.manage_contacts",
      });
    });

    it("gates delete with crm.delete", () => {
      // The review text suggested crm.manage_contacts for delete; crm.delete is
      // the stricter, already-existing atom and is applied consistently with
      // the other CRM delete routes.
      expectPermissions(ClientReportsController, {
        remove: "crm.delete",
      });
    });
  });

  describe("NotificationsController (F-05)", () => {
    it("gates reads and personal mutations with crm.view", () => {
      expectPermissions(NotificationsController, {
        findAll: "crm.view",
        getUnreadCount: "crm.view",
        markAllAsRead: "crm.view",
        markAsReadPatch: "crm.view",
        markAsReadPut: "crm.view",
        remove: "crm.view",
        getUserInfo: "crm.view",
        getAdmins: "crm.view",
      });
    });

    it("gates notification creation with crm.manage_contacts", () => {
      expectPermissions(NotificationsController, {
        create: "crm.manage_contacts",
      });
    });
  });
});

describe("NotificationsController actor id normalization (F-05)", () => {
  it("prefers userId, then id, then sub", async () => {
    const service = { findAll: jest.fn().mockResolvedValue([]) };
    const controller = new NotificationsController(service as any);

    await controller.findAll({ companyId: "c1", userId: "u1", id: "u2", sub: "u3" });
    expect(service.findAll).toHaveBeenLastCalledWith("c1", "u1", expect.anything());

    await controller.findAll({ companyId: "c1", id: "u2", sub: "u3" });
    expect(service.findAll).toHaveBeenLastCalledWith("c1", "u2", expect.anything());

    await controller.findAll({ companyId: "c1", sub: "u3" });
    expect(service.findAll).toHaveBeenLastCalledWith("c1", "u3", expect.anything());
  });

  it("passes the normalized actor (not an undefined user) to create", async () => {
    const service = { create: jest.fn().mockResolvedValue({ id: "n1" }) };
    const controller = new NotificationsController(service as any);

    await controller.create(
      { userId: "target-user", title: "Hi", body: "Body" } as any,
      { companyId: "c1", id: "actor-user" },
    );

    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "target-user" }),
      "c1",
      "actor-user",
    );
  });
});
