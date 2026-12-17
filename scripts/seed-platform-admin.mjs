// A database built from the migrations has no platform owner, and
// /platform/companies answers 403 to every company admin by design (the guard
// checks isPlatformAdmin in the database, not the tenant role). This creates or
// repairs the platform owner from the environment, so no password is ever
// written in the repo or passed on a command line.
//
//   PLATFORM_ADMIN_EMAIL=owner@example.com \
//   PLATFORM_ADMIN_PASSWORD='...' \
//   npm run seed:platform-admin
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const email = (process.env.PLATFORM_ADMIN_EMAIL ?? "").trim().toLowerCase();
const password = process.env.PLATFORM_ADMIN_PASSWORD ?? "";
const name = (process.env.PLATFORM_ADMIN_NAME ?? "Platform Admin").trim();

if (!email || !password) {
  console.error(
    "[seed:platform-admin] set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD. " +
      "The password is hashed here and never stored in clear text.",
  );
  process.exit(1);
}
if (password.length < 12) {
  console.error("[seed:platform-admin] the password needs at least 12 characters");
  process.exit(1);
}

const prisma = new PrismaClient();
const passwordHash = await bcrypt.hash(password, 12);
const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
const data = {
  name,
  passwordHash,
  isPlatformAdmin: true,
  platformRole: "PLATFORM_ADMIN",
  onboardingStatus: "completed",
  deletedAt: null,
};
const user = existing
  ? await prisma.user.update({ where: { email }, data })
  : await prisma.user.create({ data: { ...data, id: `usr-platform-${Date.now().toString(36)}`, email } });

// the platform owner is not a member of any company: platform access and tenant
// access are separate, and a membership would put them inside a tenant
const membership = await prisma.companyMembership.findUnique({ where: { userId: user.id }, select: { companyId: true } });
console.log(
  `[seed:platform-admin] ${existing ? "updated" : "created"} ${user.email} (${user.id}) — ` +
    `isPlatformAdmin true, platformRole PLATFORM_ADMIN, company membership: ${membership ? membership.companyId : "none"}`,
);
await prisma.$disconnect();
