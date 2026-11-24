import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
async function q() {
  const tasks = await p.crmTask.findMany({ where: { companyId: 'company-alpha-101' }, take: 5, orderBy: { createdAt: 'desc' } });
  console.log('CRM Tasks in DB:', tasks.length);
  tasks.forEach(t => console.log('  - Task:', t.id, t.title, t.department, t.status));

  const acts = await p.crmActivity.findMany({ where: { companyId: 'company-alpha-101' }, take: 5, orderBy: { createdAt: 'desc' } });
  console.log('CRM Activities in DB:', acts.length);
  acts.forEach(a => console.log('  - Activity:', a.id, a.type, a.title));

  const notifs = await p.crmNotification.findMany({ where: { companyId: 'company-alpha-101' }, take: 5, orderBy: { createdAt: 'desc' } });
  console.log('CRM Notifications in DB:', notifs.length);

  await p.$disconnect();
}
q().catch(console.error);
