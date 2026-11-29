import { UnauthorizedException } from "@nestjs/common";
import { JwtStrategy } from "./jwt.strategy";

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
  },
  companyMembership: {
    findUnique: jest.fn(),
  },
};

function databaseUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    email: "user@example.test",
    name: "Test User",
    nameAr: "",
    isPlatformAdmin: false,
    deletedAt: null,
    ...overrides,
  };
}

describe("JwtStrategy server-side identity", () => {
  let strategy: JwtStrategy;

  beforeEach(() => {
    jest.clearAllMocks();
    strategy = new JwtStrategy(mockPrisma as any);
  });

  it("allows a Platform Owner without tenant membership", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(
      databaseUser({ isPlatformAdmin: true }),
    );

    const result = await strategy.validate({
      userId: "user-1",
      email: "user@example.test",
      companyId: "forged-company",
      role: "ADMIN",
    });

    expect(mockPrisma.companyMembership.findUnique).not.toHaveBeenCalled();
    expect(result.isPlatformAdmin).toBe(true);
    expect(result.role).toBe("PLATFORM_ADMIN");
    expect(result.companyId).toBeUndefined();
  });

  it("derives tenant identity from active membership, not token claims", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(databaseUser());
    mockPrisma.companyMembership.findUnique.mockResolvedValue({
      userId: "user-1",
      companyId: "server-company",
      role: "VIEWER",
      status: "ACTIVE",
      company: { id: "server-company", deletedAt: null },
    });

    const result = await strategy.validate({
      userId: "user-1",
      email: "user@example.test",
      companyId: "client-supplied-company",
      role: "ADMIN",
    });

    expect(result.companyId).toBe("server-company");
    expect(result.role).toBe("VIEWER");
  });

  it("rejects a tenant user without active membership", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(databaseUser());
    mockPrisma.companyMembership.findUnique.mockResolvedValue(null);

    await expect(
      strategy.validate({ userId: "user-1", email: "user@example.test" }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("rejects a deactivated account", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(
      databaseUser({ isPlatformAdmin: true, deletedAt: new Date() }),
    );

    await expect(
      strategy.validate({ userId: "user-1", email: "user@example.test" }),
    ).rejects.toThrow("User not found or deactivated");
  });
});
