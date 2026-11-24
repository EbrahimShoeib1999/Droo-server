import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
async function q() {
  const c = await p.customer.findUnique({ where: { id: 'cmwmajty2001bvyas7b17ofis' } });
  console.log('Converted Contact in DB:', {
    id: c?.id,
    firstName: c?.firstName,
    lastName: c?.lastName,
    phone: c?.phone,
    email: c?.email,
    accountName: c?.accountName,
    companyId: c?.companyId
  });

  const l = await p.lead.findUnique({ where: { id: 'cmwm9qz5u000jvyrowp6p6y8d' } });
  console.log('Lead in DB after conversion:', {
    id: l?.id,
    status: l?.status,
    contactId: l?.contactId
  });

  await p.$disconnect();
}
q().catch(console.error);
