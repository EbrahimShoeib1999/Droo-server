import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log("===============================================================================");
  console.log("   READ-ONLY POSTGRESQL AUDIT FOR DARR-REAL-2026-11-18 RECORDS                ");
  console.log("===============================================================================\n");

  const customers = await prisma.customer.findMany({
    where: {
      OR: [
        { firstName: { contains: 'DARR-REAL-2026-11-18' } },
        { accountName: { contains: 'DARR-REAL-2026-11-18' } },
        { email: { contains: 'saudi-real' } },
      ],
    },
  });
  console.log(`[Customers] Found ${customers.length} records:`);
  customers.forEach(c => console.log(`  - ID: ${c.id} | Name: ${c.firstName || c.accountName} | Phone: ${c.phone} | Email: ${c.email} | Company: ${c.companyId}`));

  const leads = await prisma.lead.findMany({
    where: { name: { contains: 'DARR-REAL-2026-11-18' } }
  });
  console.log(`\n[Leads] Found ${leads.length} records:`);
  leads.forEach(l => console.log(`  - ID: ${l.id} | Name: ${l.name} | Status: ${l.status} | Company: ${l.companyId}`));

  const deals = await prisma.deal.findMany({
    where: { title: { contains: 'DARR-REAL-2026-11-18' } }
  });
  console.log(`\n[Deals] Found ${deals.length} records:`);
  deals.forEach(d => console.log(`  - ID: ${d.id} | Title: ${d.title} | Amount: ${d.amount} SAR | Stage: ${d.stage} | Company: ${d.companyId}`));

  const contracts = await prisma.crmContract.findMany({
    where: { title: { contains: 'DARR-REAL-2026-11-18' } }
  });
  console.log(`\n[Contracts] Found ${contracts.length} records:`);
  contracts.forEach(c => console.log(`  - ID: ${c.id} | Title: ${c.title} | Status: ${c.status} | Approval: ${c.approvalStatus} | ConvertedToTasks: ${c.convertedToTasks} | Company: ${c.companyId}`));

  await prisma.$disconnect();
}

main().catch(console.error);
