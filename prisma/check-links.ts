import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
async function q() {
  const d = await p.deal.findUnique({ where: { id: 'cmwm9pws1000bvyrol9xgj52w' } });
  console.log('Deal links:', { id: d?.id, contactId: d?.contactId, leadId: d?.leadId });
  const l = await p.lead.findUnique({ where: { id: 'cmwm9qz5u000jvyrowp6p6y8d' } });
  console.log('Lead links:', { id: l?.id, contactId: l?.contactId });
  const c = await p.crmContract.findUnique({ where: { id: 'cmwm9kj97000hvy248ttl6ps7' } });
  console.log('Contract links:', { id: c?.id, contactId: c?.contactId, dealId: c?.dealId });
  await p.$disconnect();
}
q().catch(console.error);
