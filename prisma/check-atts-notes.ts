import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
async function q() {
  const atts = await p.crmAttachment.findMany({ where: { companyId: 'company-alpha-101' }, orderBy: { createdAt: 'desc' }, take: 5 });
  console.log('Attachments count:', atts.length);
  atts.forEach(a => console.log('  - Attachment:', a.id, a.fileName, a.mimeType, a.sizeBytes, a.entityType, a.entityId));

  const notes = await p.crmNote.findMany({ where: { companyId: 'company-alpha-101' }, orderBy: { createdAt: 'desc' }, take: 5 });
  console.log('Notes count:', notes.length);
  notes.forEach(n => console.log('  - Note:', n.id, n.content.substring(0, 50), n.entityType, n.entityId));

  const acts = await p.crmActivity.findMany({ where: { companyId: 'company-alpha-101' }, orderBy: { createdAt: 'desc' }, take: 5 });
  console.log('Activities count:', acts.length);
  acts.forEach(a => console.log('  - Activity:', a.id, a.type, a.title || a.subject));

  await p.$disconnect();
}
q().catch(console.error);
