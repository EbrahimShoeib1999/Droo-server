import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { StorageService } from "./storage.service.js";
import type { StorageAdapter } from "./storage.interface.js";

function adapterMock(existingKeys: Set<string> = new Set(), getBuffer?: (key: string) => Buffer) {
  const adapter: StorageAdapter = {
    saveFile: jest.fn(async (key: string) => ({ key, sizeBytes: 1 })),
    getFileBuffer: jest.fn(async (key: string) => getBuffer ? getBuffer(key) : Buffer.from("ok")),
    getFileStream: jest.fn(async (key: string) => {
      throw new Error("not used");
    }),
    deleteFile: jest.fn(async (key: string) => {
      existingKeys.delete(key);
    }),
    fileExists: jest.fn(async (key: string) => existingKeys.has(key)),
  };
  return { adapter, existingKeys };
}

const ownKey =
  "crm/company-a/general/unscoped/123e4567-e89b-42d3-a456-426614174000.pdf";
const otherKey =
  "crm/company-b/general/unscoped/123e4567-e89b-42d3-a456-426614174001.pdf";

describe("StorageService tenant authorization", () => {
  it("allows Tenant A to access its own canonical object", async () => {
    const keys = new Set([ownKey]);
    const { adapter } = adapterMock(keys);
    const service = new StorageService(adapter as any);

    await expect(service.requireTenantFile("company-a", ownKey)).resolves.toBe(ownKey);
  });

  it("denies Tenant B from accessing Tenant A's object", async () => {
    const keys = new Set([ownKey]);
    const { adapter } = adapterMock(keys);
    const service = new StorageService(adapter as any);

    await expect(service.requireTenantFile("company-b", ownKey)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("denies traversal and alternate key encodings", () => {
    const { adapter } = adapterMock(new Set([ownKey]));
    const service = new StorageService(adapter as any);

    expect(() => service.authorizeTenantKey("company-a", "crm/company-a/../company-b/file.pdf"))
      .toThrow(BadRequestException);
    expect(() => service.authorizeTenantKey("company-a", "crm/company-a/%2e%2e/company-b/file.pdf"))
      .toThrow(BadRequestException);
    expect(() => service.authorizeTenantKey("company-a", "crm%2fcompany-a%2fgeneral%2funscoped%2ffile.pdf"))
      .toThrow(BadRequestException);
  });

  it("rejects a forged companyId-like key from overriding authenticated company context", () => {
    const { adapter } = adapterMock(new Set([otherKey]));
    const service = new StorageService(adapter as any);

    expect(() => service.authorizeTenantKey("company-a", otherKey))
      .toThrow(ForbiddenException);
  });

  it("fails closed when ownership metadata or file existence is missing", async () => {
    const { adapter } = adapterMock(new Set());
    const service = new StorageService(adapter as any);

    await expect(service.requireTenantFile("company-a", ownKey)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("allows same-tenant delete only after canonical authorization and existence checks", async () => {
    const keys = new Set([ownKey]);
    const { adapter } = adapterMock(keys);
    const service = new StorageService(adapter as any);

    const authorized = await service.requireTenantFile("company-a", ownKey);
    await service.deleteFile(authorized);
    expect(keys.has(ownKey)).toBe(false);
  });

  it("denies Tenant B from deleting Tenant A's object", async () => {
    const keys = new Set([ownKey]);
    const { adapter } = adapterMock(keys);
    const service = new StorageService(adapter as any);

    await expect(service.requireTenantFile("company-b", ownKey)).rejects.toBeInstanceOf(ForbiddenException);
    expect(keys.has(ownKey)).toBe(true);
  });
});
