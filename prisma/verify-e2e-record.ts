import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const contract = await prisma.crmContract.findFirst({
    where: { title: { contains: 'E2E-2026-11-18-Client-Alpha' } },
    orderBy: { createdAt: 'desc' }
  });

  console.log('=== POSTGRESQL READ-ONLY VERIFICATION ===');
  console.log('ID:', contract?.id);
  console.log('Title:', contract?.title);
  console.log('Status:', contract?.status);
  console.log('ApprovalStatus:', contract?.approvalStatus);
  console.log('CompanyId:', contract?.companyId);
  console.log('CreatedBy:', contract?.createdBy);
  console.log('Form client name:', (contract?.form as any)?.client?.name);
  console.log('CreatedAt:', contract?.createdAt);
  console.log('=========================================');

  await prisma.$disconnect();
}

main().catch(console.error);
