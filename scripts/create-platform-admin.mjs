import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { loadEnv } from "../src/config/env.js";

const env = loadEnv();
const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });

const EMAIL = "admin@droo.local";
const PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD;

if (!PASSWORD) {
  console.error("Missing PLATFORM_ADMIN_PASSWORD. Set it before running this script.");
  process.exit(1);
}

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = await prisma.user.upsert({
    where: { email: EMAIL.toLowerCase() },
    update: { passwordHash, name: "مدير النظام", nameAr: "مدير النظام", isPlatformAdmin: true },
    create: {
      id: "usr-platform-admin",
      email: EMAIL.toLowerCase(),
      name: "مدير النظام",
      nameAr: "مدير النظام",
      passwordHash,
      isPlatformAdmin: true,
    },
  });
  console.log(`[create-admin] user ${user.id} (${user.email}) isPlatformAdmin=${user.isPlatformAdmin} ready`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
