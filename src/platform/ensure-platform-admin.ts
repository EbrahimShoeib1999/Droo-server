import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";

/**
 * Guarantees the platform owner exists.
 *
 * A database built from the migrations has no platform admin, and every
 * /platform route answers 403 without one, so a fresh or zeroed database is
 * unusable until somebody runs a seed by hand. This runs at boot instead
 * (createNestApp, so the serverless entry gets it too).
 *
 * Rules, in order:
 *  - no PLATFORM_ADMIN_EMAIL configured  -> nothing to do (a tenant-only deploy
 *    must not invent an owner);
 *  - a user with that email exists       -> left exactly as it is: no second
 *    row, and the password is never re-hashed or replaced on every boot;
 *  - no such user                        -> created from the configured email
 *    and password with the app's own bcrypt hashing.
 *
 * The password is only read to hash it once, at creation. It is never logged.
 */

export type EnsurePlatformAdminResult =
  | { status: "created"; email: string; userId: string }
  | { status: "present"; email: string; userId: string; isPlatformAdmin: boolean }
  | { status: "skipped"; reason: "not-configured" | "no-password" };

export interface EnsurePlatformAdminConfig {
  email?: string;
  password?: string;
  name?: string;
}

export const MIN_PLATFORM_ADMIN_PASSWORD_LENGTH = 12;

export function platformAdminConfigFromEnv(env: Record<string, string | undefined>): EnsurePlatformAdminConfig {
  return {
    email: env.PLATFORM_ADMIN_EMAIL,
    password: env.PLATFORM_ADMIN_PASSWORD,
    name: env.PLATFORM_ADMIN_NAME,
  };
}

export async function ensurePlatformAdmin(
  prisma: PrismaClient,
  config: EnsurePlatformAdminConfig,
): Promise<EnsurePlatformAdminResult> {
  const email = (config.email ?? "").trim().toLowerCase();
  if (!email) return { status: "skipped", reason: "not-configured" };

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, isPlatformAdmin: true, deletedAt: true },
  });
  if (existing) {
    return { status: "present", email, userId: existing.id, isPlatformAdmin: existing.isPlatformAdmin === true };
  }

  const password = config.password ?? "";
  if (password.length < MIN_PLATFORM_ADMIN_PASSWORD_LENGTH) {
    // The account is missing and cannot be created safely: say so loudly rather
    // than booting into a state where nobody can reach /platform.
    return { status: "skipped", reason: "no-password" };
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const created = await prisma.user.create({
    data: {
      id: `usr-platform-${Date.now().toString(36)}`,
      email,
      name: (config.name ?? "Platform Admin").trim() || "Platform Admin",
      passwordHash,
      isPlatformAdmin: true,
      platformRole: "PLATFORM_ADMIN",
      onboardingStatus: "completed",
    },
    select: { id: true },
  });

  // The platform owner is not a member of any company: platform access and
  // tenant access are separate, and a membership would put them inside a tenant.
  return { status: "created", email, userId: created.id };
}

export function describeEnsurePlatformAdmin(result: EnsurePlatformAdminResult): string {
  switch (result.status) {
    case "created":
      return `[platform-admin] created platform owner ${result.email} (${result.userId})`;
    case "present":
      return result.isPlatformAdmin
        ? `[platform-admin] platform owner ${result.email} already present (${result.userId}); left unchanged`
        : `[platform-admin] WARNING: ${result.email} exists (${result.userId}) but is not a platform admin; left unchanged`;
    case "skipped":
      return result.reason === "not-configured"
        ? "[platform-admin] PLATFORM_ADMIN_EMAIL not set; no platform owner ensured"
        : "[platform-admin] WARNING: PLATFORM_ADMIN_EMAIL is set but no user exists and PLATFORM_ADMIN_PASSWORD is missing or shorter than 12 characters; no platform owner created";
  }
}
