const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({
  datasources: {
    db: { url: 'postgresql://darrow:root@localhost:5432/darrow_dev' },
  },
});

async function main() {
  console.log('--- CONNECTED VIA PRISMA TO darrow_dev ---');

  // Check DepartmentTask count
  const taskCount = await prisma.departmentTask.count();
  console.log('Total DepartmentTask records:', taskCount);

  // Check CrmContract count
  const contractCount = await prisma.crmContract.count();
  console.log('Total CrmContract records:', contractCount);

  // Check if any DepartmentTask has contractId and serviceItemId
  const convertedTasks = await prisma.departmentTask.findMany({
    where: { contractId: { not: null } },
    select: {
      id: true,
      companyId: true,
      contractId: true,
      serviceItemId: true,
      title: true,
      createdAt: true,
      deletedAt: true,
    },
  });
  console.log('Converted DepartmentTask count:', convertedTasks.length);
  if (convertedTasks.length > 0) {
    console.log('Sample converted tasks:', convertedTasks.slice(0, 5));
  }

  // Check for duplicates
  const dupMap = new Map();
  for (const t of convertedTasks) {
    if (t.serviceItemId && !t.deletedAt) {
      const key = `${t.companyId}:${t.contractId}:${t.serviceItemId}`;
      dupMap.set(key, (dupMap.get(key) || 0) + 1);
    }
  }
  const duplicates = [...dupMap.entries()].filter(([_, count]) => count > 1);
  console.log('Duplicates found:', duplicates);

  // Raw SQL to inspect indexes and _prisma_migrations
  const indexes = await prisma.$queryRawUnsafe(`
    SELECT indexname, indexdef 
    FROM pg_indexes 
    WHERE tablename = 'DepartmentTask'
  `);
  console.log('\nExisting indexes on DepartmentTask:');
  for (const idx of indexes) {
    console.log(` - ${idx.indexname}: ${idx.indexdef}`);
  }

  const sampleContract = await prisma.crmContract.findMany({
    take: 3,
    select: {
      id: true,
      companyId: true,
      contractNumber: true,
      form: true,
      createdTaskIds: true,
    },
  });
  console.log('\nSample CrmContract records:');
  for (const c of sampleContract) {
    console.log(` - Contract ${c.contractNumber} (${c.id}): createdTaskIds:`, c.createdTaskIds);
    if (c.form && c.form.services) {
      console.log('   form.services count:', c.form.services.length);
      console.log('   form.services sample:', JSON.stringify(c.form.services.slice(0, 2)));
    }
  }

  // Check _prisma_migrations
  try {
    const migRows = await prisma.$queryRawUnsafe(`
      SELECT "id", "migration_name", "applied_steps_count", "finished_at" 
      FROM "_prisma_migrations" 
      ORDER BY "started_at" ASC
    `);
    console.log('\nMigrations in _prisma_migrations:', migRows.length);
    for (const r of migRows) {
      console.log(` - ${r.migration_name} | applied: ${r.applied_steps_count} | finished: ${r.finished_at}`);
    }
  } catch (e) {
    console.log('\n_prisma_migrations check error:', e.message);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
