const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

async function main() {
  const prisma = new PrismaClient();
  const email = 'platform.admin@d-arrow.local';
  
  try {
    // Check if user exists
    const existing = await prisma.user.findUnique({ where: { email } });
    
    if (existing) {
      console.log('User exists, updating isPlatformAdmin to true');
      await prisma.user.update({
        where: { email },
        data: { isPlatformAdmin: true }
      });
      console.log('Updated user:', existing.email);
    } else {
      console.log('User does not exist, creating new user');
      const passwordHash = await bcrypt.hash('TempPass123!', 12);
      const user = await prisma.user.create({
        data: {
          id: 'demo-admin-' + Date.now(),
          email: email,
          passwordHash,
          name: 'Platform Admin',
          nameAr: '',
          isPlatformAdmin: true,
          onboardingStatus: 'pending',
        },
      });
      console.log('Created new user:', user.email);
    }
    
    // Find the user and display info
    const user = await prisma.user.findUnique({ where: { email } });
    console.log('Final user state:');
    console.log('  email:', user.email);
    console.log('  isPlatformAdmin:', user.isPlatformAdmin);
    console.log('  name:', user.name);
    
    await prisma.$disconnect();
  } catch (e) {
    console.error('Error:', e);
    await prisma.$disconnect();
    process.exit(1);
  }
}

main();