// Manual repair tool for the platform owner. The app itself ensures the owner
// at boot (src/platform/ensure-platform-admin.ts), so this is only for an
// explicit, one-off fix - for example changing the password on purpose.
//
//   PLATFORM_ADMIN_EMAIL=owner@example.com npm run seed:platform-admin
//     -> creates the owner if it is missing, does nothing if it exists
//   PLATFORM_ADMIN_PASSWORD='...' PLATFORM_ADMIN_FORCE_PASSWORD=1 npm run seed:platform-admin
//     -> also replaces the password of an existing owner
//
// The password is hashed here and never stored in the repo or passed on a
// command line in clear text beyond the environment.
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const email = (process.env.PLATFORM_ADMIN_EMAIL ?? "").trim().toLowerCase();
const password = process.env.PLATFORM_ADMIN_PASSWORD ?? "";
const name = (process.env.PLATFORM_ADMIN_NAME ?? "Platform Admin").trim();
const forcePassword = process.env.PLATFORM_ADMIN_FORCE_PASSWORD === "1";

if (!email) {
  console.error("[seed:platform-admin] set PLATFORM_ADMIN_EMAIL (and PLATFORM_ADMIN_PASSWORD the first time).");
  process.exit(1);
}
if (password && password.length < 12) {
  console.error("[seed:platform-admin] the password needs at least 12 characters");
  process.exit(1);
}

const prisma = new PrismaClient();
const existing = await prisma.user.findUnique({
  where: { email },
  select: { id: true, isPlatformAdmin: true, platformRole: true },
});

if (existing) {
  // No password churn: an existing owner keeps its password unless asked.
  if (forcePassword) {
    if (!password) {
      console.error("[seed:platform-admin] PLATFORM_ADMIN_FORCE_PASSWORD=1 needs PLATFORM_ADMIN_PASSWORD");
      process.exit(1);
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.update({
      where: { email },
      data: { passwordHash, isPlatformAdmin: true, platformRole: "PLATFORM_ADMIN", deletedAt: null },
    });
    console.log(`[seed:platform-admin] password replaced for ${email} (${existing.id})`);
  } else {
    console.log(
      `[seed:platform-admin] ${email} already exists (${existing.id}, isPlatformAdmin=${existing.isPlatformAdmin}); ` +
        "left unchanged (set PLATFORM_ADMIN_FORCE_PASSWORD=1 to replace the password)",
    );
  }
  await prisma.$disconnect();
  process.exit(0);
}

if (password.length < 12) {
  console.error("[seed:platform-admin] the owner is missing: PLATFORM_ADMIN_PASSWORD (12+ characters) is required to create it");
  await prisma.$disconnect();
  process.exit(1);
}

const passwordHash = await bcrypt.hash(password, 12);
const user = await prisma.user.create({
  data: {
    id: `usr-platform-${Date.now().toString(36)}`,
    email,
    name: name || "Platform Admin",
    passwordHash,
    isPlatformAdmin: true,
    platformRole: "PLATFORM_ADMIN",
    onboardingStatus: "completed",
  },
  select: { id: true },
});
// the platform owner is not a member of any company: platform access and tenant
// access are separate, and a membership would put them inside a tenant
const membership = await prisma.companyMembership.findUnique({ where: { userId: user.id }, select: { companyId: true } });
console.log(
  `[seed:platform-admin] created ${email} (${user.id}) — isPlatformAdmin true, platformRole PLATFORM_ADMIN, ` +
    `company membership: ${membership ? membership.companyId : "none"}`,
);
await prisma.$disconnect();
