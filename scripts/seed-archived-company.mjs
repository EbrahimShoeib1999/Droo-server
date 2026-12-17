import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

const before = await prisma.company.findMany({ select: { id: true, name: true, status: true } });
console.log('companies before:', JSON.stringify(before.map(c => [c.id, c.status])));

const hasArchived = before.some(c => c.status === 'ARCHIVED');
if (!hasArchived) {
  await prisma.company.create({
    data: {
      id: 'cmp-qassim',
      name: 'Qassim Trading Est.',
      code: 'qassim',
      status: 'ARCHIVED',
      primaryActivity: 'تجارة تجزئة',
      defaultCurrency: 'SAR',
    },
  });
  console.log('created cmp-qassim ARCHIVED');
}

const after = await prisma.company.findMany({ select: { id: true, name: true, status: true }, orderBy: { id: 'asc' } });
console.log('companies after:', JSON.stringify(after.map(c => [c.id, c.status])));
await prisma.$disconnect();
