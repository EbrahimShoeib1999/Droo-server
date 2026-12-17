import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import fs from 'fs';

const prisma = new PrismaClient();
const email = 'harness.owner@droo.local';
const password = 'Harness!Owner#2026';

const existing = await prisma.user.findUnique({ where: { email } });
const hash = await bcrypt.hash(password, 10);

let user = existing;
if (!user) {
  user = await prisma.user.create({
    data: {
      id: 'usr-harness-owner',
      email,
      name: 'Harness Owner',
      nameAr: 'مالك الاختبار',
      passwordHash: hash,
      locale: 'ar',
      onboardingStatus: 'complete',
      isPlatformAdmin: false,
    },
  });
  console.log('created user', user.id);
} else {
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hash } });
  console.log('reused user', user.id);
}

const membership = await prisma.companyMembership.findUnique({ where: { userId: user.id } });
if (!membership) {
  await prisma.companyMembership.create({
    data: { userId: user.id, companyId: 'cmp-nakheel', role: 'ADMIN', status: 'ACTIVE' },
  });
  console.log('created membership in cmp-nakheel as ADMIN');
} else {
  console.log('membership already present:', membership.companyId, membership.role);
}

fs.writeFileSync('/tmp/harness-login.json', JSON.stringify({ email, password }));
await prisma.$disconnect();
