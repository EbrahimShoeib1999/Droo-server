const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const userEmail = 'platform.admin@d-arrow.local';
  
  // Find the user
  const user = await prisma.user.findUnique({ where: { email: userEmail } });
  
  if (!user) {
    console.log('User not found');
    await prisma.$disconnect();
    return;
  }
  
  console.log('User found:', user.email, 'isPlatformAdmin:', user.isPlatformAdmin);
  
  // Find any company
  const companies = await prisma.$queryRaw`SELECT * FROM company LIMIT 1`;
  
  if (companies.length === 0) {
    console.log('No companies found in database');
    // Try to find any table that has companies
    const tables = await prisma.$queryRaw`SHOW TABLES`;
    console.log('Tables:', tables);
    await prisma.$disconnect();
    return;
  }
  
  const companyId = companies[0].id;
  console.log('Using company ID:', companyId);
  
  // Create company membership
  const membership = await prisma.companyMembership.create({
    data: {
      userId: user.id,
      companyId: companyId,
      role: 'ADMIN',
      joinedAt: new Date(),
      status: 'ACTIVE'
    }
  });
  
  console.log('Created membership:', membership.id, 'for company ID:', companyId);
  
  // Verify
  const updatedUser = await prisma.user.findUnique({ where: { email: userEmail } });
  console.log('User company memberships count:', updatedUser.companyMemberships?.length || 0);
  
  await prisma.$disconnect();
  console.log('Done!');
}

main().catch(e => { console.error(e); prisma.$disconnect(); });