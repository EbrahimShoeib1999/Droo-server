import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
async function q() {
  const cust = await p.customer.findUnique({ where: { id: 'cmwm9qsr6000fvyro0nmply2q' } });
  console.log('Customer in DB:', {
    id: cust?.id,
    firstName: cust?.firstName,
    lastName: cust?.lastName,
    phone: cust?.phone,
    city: cust?.city,
    updatedAt: cust?.updatedAt
  });

  const lead = await p.lead.findUnique({ where: { id: 'cmwm9qz5u000jvyrowp6p6y8d' } });
  console.log('Lead in DB:', {
    id: lead?.id,
    name: lead?.name,
    status: lead?.status,
    updatedAt: lead?.updatedAt
  });

  const deal = await p.deal.findUnique({ where: { id: 'cmwm9pws1000bvyrol9xgj52w' } });
  console.log('Deal in DB:', {
    id: deal?.id,
    title: deal?.title,
    amount: deal?.amount,
    currency: deal?.currency,
    stage: deal?.stage,
    updatedAt: deal?.updatedAt
  });

  await p.$disconnect();
}
q().catch(console.error);
