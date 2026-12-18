import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "./auth.service";

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
    update: jest.fn().mockResolvedValue({}),
  },
  companyMembership: {
    findUnique: jest.fn(),
    findFirst: jest.fn().mockResolvedValue(null),
  },
  refreshToken: {
    create: jest.fn(),
  },
};

const mockJwt = {
  sign: jest.fn().mockReturnValue("signed-access-token"),
};

function platformUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "platform-owner-1",
    email: "owner@example.test",
    passwordHash: "password-hash",
    name: "Platform Owner",
    nameAr: "",
    isPlatformAdmin: true,
    deletedAt: null,
    ...overrides,
  };
}

function tenantUser(overrides: Record<string, unknown> = {}) {
  return platformUser({
    id: "tenant-user-1",
    email: "tenant@example.test",
    isPlatformAdmin: false,
    ...overrides,
  });
}

describe("AuthService token issuance", () => {
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.refreshToken.create.mockResolvedValue({});
    service = new AuthService(mockPrisma as any, mockJwt as any, {
      provisionCompany: jest.fn().mockResolvedValue({ provisioned: true, reason: "PROVISIONED" }),
    } as any);
    jest.spyOn(service, "verifyPassword").mockResolvedValue(true);
  });

  it("authenticates a Platform Owner without company membership", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(platformUser());

    const result = await service.login({
      email: "owner@example.test",
      password: "valid-password",
    });

    expect(mockPrisma.companyMembership.findUnique).not.toHaveBeenCalled();
    expect(mockJwt.sign).toHaveBeenCalledWith({
      userId: "platform-owner-1",
      email: "owner@example.test",
      role: "PLATFORM_ADMIN",
      companyId: undefined,
    });
    expect(result.user.isPlatformAdmin).toBe(true);
    expect(result.user.role).toBe("PLATFORM_ADMIN");
    expect(result.user.companyId).toBeUndefined();
    expect(mockPrisma.refreshToken.create).toHaveBeenCalledTimes(1);
  });

  it("rejects a deactivated Platform Owner", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(
      platformUser({ deletedAt: new Date("2026-01-01T00:00:00Z") }),
    );

    await expect(
      service.login({ email: "owner@example.test", password: "valid-password" }),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.companyMembership.findUnique).not.toHaveBeenCalled();
    expect(mockJwt.sign).not.toHaveBeenCalled();
  });

  it("authenticates a tenant user with active company membership", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(tenantUser());
    mockPrisma.companyMembership.findUnique.mockResolvedValue({
      userId: "tenant-user-1",
      companyId: "company-a",
      role: "ADMIN",
      status: "ACTIVE",
      company: { id: "company-a", name: "Company A", deletedAt: null },
    });

    const result = await service.login({
      email: "tenant@example.test",
      password: "valid-password",
    });

    expect(mockJwt.sign).toHaveBeenCalledWith({
      userId: "tenant-user-1",
      email: "tenant@example.test",
      role: "ADMIN",
      companyId: "company-a",
    });
    expect(result.user.companyId).toBe("company-a");
    expect(result.user.companyName).toBe("Company A");
  });

  it("rejects a tenant user without company membership", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(tenantUser());
    mockPrisma.companyMembership.findUnique.mockResolvedValue(null);

    await expect(
      service.login({ email: "tenant@example.test", password: "valid-password" }),
    ).rejects.toThrow("Account has no active company membership");
    expect(mockJwt.sign).not.toHaveBeenCalled();
  });

  it("rejects a tenant user with inactive membership", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(tenantUser());
    mockPrisma.companyMembership.findUnique.mockResolvedValue({
      userId: "tenant-user-1",
      companyId: "company-a",
      role: "ADMIN",
      status: "SUSPENDED",
      company: { id: "company-a", name: "Company A", deletedAt: null },
    });

    await expect(
      service.login({ email: "tenant@example.test", password: "valid-password" }),
    ).rejects.toThrow("Membership is SUSPENDED");
    expect(mockJwt.sign).not.toHaveBeenCalled();
  });

  it("rejects invalid credentials before token issuance", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(tenantUser());
    jest.spyOn(service, "verifyPassword").mockResolvedValue(false);

    await expect(
      service.login({ email: "tenant@example.test", password: "wrong-password" }),
    ).rejects.toThrow(UnauthorizedException);
    expect(mockJwt.sign).not.toHaveBeenCalled();
  });
});
