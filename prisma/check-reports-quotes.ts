import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
async function q() {
  const reports = await p.crmClientReport.findMany({ take: 5 });
  console.log('Client Reports count:', reports.length);
  reports.forEach(r => console.log('  - Report:', r.id, r.title, r.publicToken, r.companyId));

  const quotes = await p.crmQuotation.findMany({ take: 5 });
  console.log('Quotations count:', quotes.length);
  quotes.forEach(q => console.log('  - Quote:', q.id, q.title, q.total, q.companyId));

  await p.$disconnect();
}
q().catch(console.error);
