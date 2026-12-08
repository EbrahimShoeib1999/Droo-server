import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AuthService } from "./auth.service.js";

describe("AuthService password reset & change", () => {
  const makeService = () => {
    const prisma: any = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      passwordResetToken: {
        deleteMany: jest.fn(),
        create: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      refreshToken: {
        deleteMany: jest.fn(),
      },
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    const jwt: any = { sign: jest.fn(() => "signed") };
    return { service: new AuthService(prisma, jwt, { provisionCompany: jest.fn() } as any), prisma };
  };

  it("forgotPassword returns generic message for unknown email without leaking existence", async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);

    const res = await service.forgotPassword("nobody@example.com");
    expect(res.message).toContain("If an account");
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it("forgotPassword stores SHA-256 hashed token for active user", async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue({ id: "u1", email: "a@b.com", deletedAt: null });

    await service.forgotPassword("A@B.COM");
    expect(prisma.passwordResetToken.create).toHaveBeenCalledTimes(1);
    const created = prisma.passwordResetToken.create.mock.calls[0][0].data;
    expect(created.userId).toBe("u1");
    expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("resetPassword rejects expired or used tokens", async () => {
    const { service, prisma } = makeService();
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: "t1",
      userId: "u1",
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 60000),
    });

    await expect(service.resetPassword("raw-tok", "NewPass123!")).rejects.toThrow(BadRequestException);
  });

  it("resetPassword updates password hash and revokes all refresh tokens", async () => {
    const { service, prisma } = makeService();
    const raw = "valid-raw-token";
    const hash = createHash("sha256").update(raw).digest("hex");
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: "t1",
      tokenHash: hash,
      userId: "u1",
      usedAt: null,
      expiresAt: new Date(Date.now() + 60000),
    });
    prisma.passwordResetToken.updateMany.mockResolvedValue({ count: 1 });

    const res = await service.resetPassword(raw, "NewPass123!");
    expect(res.message).toContain("reset successfully");
    expect(prisma.user.update).toHaveBeenCalled();
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });

  // bcryptjs at the production cost factor (12) is CPU-bound and can take
  // several seconds per hash on shared/CI hardware; the default 5s Jest timeout
  // is too tight for a hash + compare. This is a test-budget fix only.
  it("changePassword rejects wrong current password", async () => {
    const { service, prisma } = makeService();
    const hash = await service.hashPassword("Correct123!");
    prisma.user.findUnique.mockResolvedValue({ id: "u1", passwordHash: hash, deletedAt: null });

    await expect(service.changePassword("u1", "Wrong123!", "NewPass123!")).rejects.toThrow(
      UnauthorizedException,
    );
  }, 60000);
});
