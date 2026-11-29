import { PlatformAdminGuard } from "./platform-admin.guard";
import { PrismaService } from "../common/prisma.service";

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
  },
  $connect: jest.fn(),
  $disconnect: jest.fn(),
};

jest.mock("../common/prisma.service", () => ({
  PrismaService: jest.fn().mockImplementation(() => mockPrisma),
}));

describe("PlatformAdminGuard", () => {
  let guard: PlatformAdminGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new PlatformAdminGuard(mockPrisma as any);
  });

  it("denies when user is not authenticated", async () => {
    const ctx: any = {
      switchToHttp: () => ({ getRequest: () => ({ user: null }) }),
    };
    await expect(guard.canActivate(ctx)).rejects.toThrow("Authentication required");
  });

  it("denies when user is not platform admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      isPlatformAdmin: false,
      deletedAt: null,
    });
    const ctx: any = {
      switchToHttp: () => ({ getRequest: () => ({ user: { id: "user-1" } }) }),
    };
    await expect(guard.canActivate(ctx)).rejects.toThrow(
      "Platform Owner or Administrator privileges required",
    );
  });

  it("denies when account is deactivated", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      isPlatformAdmin: true,
      deletedAt: new Date(),
    });
    const ctx: any = {
      switchToHttp: () => ({ getRequest: () => ({ user: { id: "user-1" } }) }),
    };
    await expect(guard.canActivate(ctx)).rejects.toThrow("Account is deactivated");
  });

  it("allows platform admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      isPlatformAdmin: true,
      deletedAt: null,
    });
    const ctx: any = {
      switchToHttp: () => ({ getRequest: () => ({ user: { id: "user-1", isPlatformAdmin: true } }) }),
    };
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it("verifies against database, not JWT claim alone", async () => {
    // JWT claims isPlatformAdmin=true but DB says false -> must deny
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      isPlatformAdmin: false,
      deletedAt: null,
    });
    const ctx: any = {
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: "user-1", isPlatformAdmin: true } }),
      }),
    };
    await expect(guard.canActivate(ctx)).rejects.toThrow(
      "Platform Owner or Administrator privileges required",
    );
    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: { id: true, isPlatformAdmin: true, deletedAt: true },
    });
  });
});
