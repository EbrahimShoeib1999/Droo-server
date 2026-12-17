/**
 * Demo dataset for the Droo demo company (cmp-nakheel).
 * Arabic names, EGP amounts, enough rows to page, filter and address by id.
 * Idempotent: fixed ids, upserts, safe to re-run.
 *
 * This is local demo data for the contract harness and client demos.
 * It is NOT prisma/seed.ts and must not be confused with it.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const COMPANY = 'cmp-nakheel';
const CURRENCY = 'EGP';
const now = new Date();
const day = (offset) => new Date(now.getTime() + offset * 86400000);

const log = (what, n) => console.log(`  ${what}: ${n}`);
const failures = [];

async function section(name, fn) {
  try {
    const n = await fn();
    log(name, n ?? 'ok');
  } catch (e) {
    const msg = (e.message || String(e)).split('\n').filter(Boolean).slice(-1)[0] || 'unknown';
    failures.push(`${name}: ${msg.slice(0, 160)}`);
    console.log(`  ${name}: FAILED ${((e.message || '').split('\n').filter(Boolean).slice(-1)[0] || 'unknown').slice(0, 160)}`);
  }
}

// ---------------------------------------------------------------- users + people
const PEOPLE = [
  { id: 'usr-ahmed-hassan', email: 'ahmed.hassan@nakheel.demo', name: 'Ahmed Hassan', nameAr: 'أحمد حسن', job: 'Sales Manager', jobAr: 'مدير المبيعات' },
  { id: 'usr-mona-adel', email: 'mona.adel@nakheel.demo', name: 'Mona Adel', nameAr: 'منى عادل', job: 'Senior Accountant', jobAr: 'محاسب أول' },
  { id: 'usr-karim-fathy', email: 'karim.fathy@nakheel.demo', name: 'Karim Fathy', nameAr: 'كريم فتحي', job: 'Project Manager', jobAr: 'مدير مشاريع' },
  { id: 'usr-sara-nabil', email: 'sara.nabil@nakheel.demo', name: 'Sara Nabil', nameAr: 'سارة نبيل', job: 'HR Specialist', jobAr: 'أخصائية موارد بشرية' },
  { id: 'usr-omar-sayed', email: 'omar.sayed@nakheel.demo', name: 'Omar Sayed', nameAr: 'عمر سيد', job: 'Field Engineer', jobAr: 'مهندس موقع' },
  { id: 'usr-hala-mahmoud', email: 'hala.mahmoud@nakheel.demo', name: 'Hala Mahmoud', nameAr: 'هالة محمود', job: 'CRM Officer', jobAr: 'مسؤولة علاقات عملاء' },
];

await section('performance cycles + appraisals', async () => {
  const cycles = [
    ['perf-cycle-2026', 'تقييم الأداء السنوي 2026', 'annual', 'active'],
    ['perf-cycle-h2', 'تقييم النصف الثاني 2026', 'semi_annual', 'draft'],
  ];
  for (const [id, name, type, status] of cycles) {
    await prisma.performanceCycle.upsert({
      where: { id }, update: { status },
      create: { id, companyId: COMPANY, name, type, start: day(-60), end: day(120), status, createdBy: PEOPLE[0].id },
    });
  }
  const grades = [['emp-ahmed-hassan', 'A', 92], ['emp-sara-nabil', 'B', 81], ['emp-omar-sayed', 'B', 78]];
  for (const [employeeId, grade, points] of grades) {
    await prisma.performanceAppraisal.upsert({
      where: { cycleId_employeeId: { cycleId: 'perf-cycle-2026', employeeId } },
      update: { grade, points },
      create: { companyId: COMPANY, cycleId: 'perf-cycle-2026', employeeId, grade, points, updatedBy: PEOPLE[0].id },
    });
  }
  return cycles.length + grades.length;
});

await section('crm tasks', async () => {
  const rows = [
    ['crm-task-1', 'متابعة عرض السعر مع شركة النيل', 'follow_up', 'pending', 'high', 'lead-1'],
    ['crm-task-2', 'تجهيز عرض تقديمي لمؤسسة الدلتا', 'meeting', 'in_progress', 'medium', 'lead-2'],
    ['crm-task-3', 'الاتصال بمجموعة الأهرام لتجديد العقد', 'call', 'pending', 'high', 'customer'],
    ['crm-task-4', 'إرسال تذكير بسداد الدفعة', 'email', 'completed', 'low', 'deal-3'],
  ];
  for (const [id, title, taskType, status, priority, entityId] of rows) {
    await prisma.crmTask.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, title, taskType, status, priority, entityType: 'lead', entityId, assigneeId: PEOPLE[0].id, ownerId: PEOPLE[0].id, dueDate: day(3) },
    });
  }
  return rows.length;
});

await section('company profile', async () => {
  await prisma.company.update({
    where: { id: COMPANY },
    data: {
      nameAr: 'شركة النخيل للتجارة',
      email: 'info@nakheel.demo',
      phone: '+20 100 555 0100',
      address: '١٢ شارع التحرير، الدقي، الجيزة',
      defaultCurrency: 'EGP',
    },
  });
  return 1;
});

await section('users', async () => {
  const hash = await bcrypt.hash('Demo!Pass#2026', 10);
  for (const p of PEOPLE) {
    await prisma.user.upsert({
      where: { id: p.id },
      update: {},
      create: { id: p.id, email: p.email, name: p.name, nameAr: p.nameAr, passwordHash: hash, locale: 'ar', onboardingStatus: 'complete' },
    });
    await prisma.companyMembership.upsert({
      where: { userId: p.id },
      update: {},
      create: { userId: p.id, companyId: COMPANY, role: 'EMPLOYEE', status: 'ACTIVE' },
    });
  }
  return PEOPLE.length;
});

await section('employees', async () => {
  let n = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    await prisma.employee.upsert({
      where: { id: `emp-${p.id.slice(4)}` },
      update: {},
      create: {
        id: `emp-${p.id.slice(4)}`,
        userId: p.id,
        companyId: COMPANY,
        employeeNumber: `NK-${String(i + 1).padStart(4, '0')}`,
        jobTitle: p.job,
        jobTitleAr: p.jobAr,
        firstName: p.name.split(' ')[0],
        lastName: p.name.split(' ').slice(1).join(' '),
        joiningDate: day(-400 + i * 40),
        employmentStatus: 'ACTIVE',
        workMode: 'OFFICE',
        country: 'EG',
        salary: 18000 + i * 3500,
        currency: CURRENCY,
      },
    });
    n++;
  }
  return n;
});

// ---------------------------------------------------------------- CRM
await section('pipelines', async () => {
  await prisma.pipeline.upsert({
    where: { id: 'pipe-sales' }, update: {},
    create: { id: 'pipe-sales', companyId: COMPANY, name: 'خط المبيعات' },
  });
  const stages = ['عميل محتمل', 'تواصل أولي', 'عرض سعر', 'تفاوض', 'إغلاق'];
  for (let i = 0; i < stages.length; i++) {
    await prisma.pipelineStage.upsert({
      where: { id: `stage-${i}` }, update: {},
      create: { id: `stage-${i}`, pipelineId: 'pipe-sales', name: stages[i], order: i },
    });
  }
  return stages.length;
});

await section('leads', async () => {
  const rows = [
    ['lead-1', 'شركة النيل للتطوير العقاري', 'nile.dev@example.com', 'QUALIFIED', 'WEBSITE', 'HIGH'],
    ['lead-2', 'مؤسسة الدلتا للصناعات الغذائية', 'delta.food@example.com', 'CONTACTED', 'REFERRAL', 'MEDIUM'],
    ['lead-3', 'مجموعة الأهرام للمقاولات', 'ahram.cons@example.com', 'NEW', 'LINKEDIN', 'HIGH'],
    ['lead-4', 'شركة الإسكندرية للشحن', 'alex.ship@example.com', 'NEGOTIATION', 'EVENT', 'URGENT'],
    ['lead-5', 'مصنع الشرق للبلاستيك', 'sharq.plast@example.com', 'CLOSED_LOST', 'COLD_CALL', 'LOW'],
    ['lead-6', 'شركة سيناء للطاقة الشمسية', 'sinai.solar@example.com', 'NEW', 'WEBSITE', 'MEDIUM'],
  ];
  for (const [id, name, email, status, source, priority] of rows) {
    await prisma.lead.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, name, companyName: name, email, status, source, priority, assignedToId: PEOPLE[0].id, notes: 'عميل تجريبي للعرض' },
    });
  }
  return rows.length;
});

await section('deals', async () => {
  const rows = [
    ['deal-1', 'توريد أنظمة ERP لشركة النيل', 450000, 'NEGOTIATION', 70],
    ['deal-2', 'عقد صيانة سنوي - الدلتا', 180000, 'VALUE_PROPOSAL', 50],
    ['deal-3', 'مشروع أتمتة المخازن - الأهرام', 920000, 'CLOSED_WON', 100],
    ['deal-4', 'استشارات تحول رقمي - الإسكندرية', 260000, 'QUALIFICATION', 35],
  ];
  for (const [id, title, amount, stage, probability] of rows) {
    await prisma.deal.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, title, amount: amount * 100, currency: CURRENCY, stage, probability, expectedCloseDate: day(30), assignedToId: PEOPLE[0].id },
    });
  }
  return rows.length;
});

await section('customers', async () => {
  const rows = [
    ['cust-nile', 'شركة النيل للتطوير العقاري', 'nile@example.com', '01001234567'],
    ['cust-delta', 'مؤسسة الدلتا للصناعات الغذائية', 'delta@example.com', '01102345678'],
    ['cust-ahram', 'مجموعة الأهرام للمقاولات', 'ahram@example.com', '01203456789'],
  ];
  for (const [id, name, email, phone] of rows) {
    await prisma.customer.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, type: 'COMPANY', accountName: name, legalName: name, email, phone, city: 'القاهرة', country: 'EG', status: 'ACTIVE' },
    });
  }
  return rows.length;
});

await section('crm activities', async () => {
  const rows = [
    ['act-1', 'مكالمة متابعة مع مدير المشتريات', 'LEAD', 'lead-1'],
    ['act-2', 'اجتماع عرض المنتج', 'DEAL', 'deal-1'],
    ['act-3', 'إرسال عرض سعر', 'DEAL', 'deal-2'],
    ['act-4', 'زيارة موقع العميل', 'CUSTOMER', 'cust-ahram'],
    ['act-5', 'متابعة تحصيل دفعة', 'DEAL', 'deal-3'],
  ];
  for (const [id, subject, entityType, entityId] of rows) {
    await prisma.crmActivity.upsert({
      where: { id }, update: { durationMinutes: 30 + (rows.length % 3) * 15 },
      create: { id, companyId: COMPANY, userId: PEOPLE[0].id, subject, entityType, entityId, description: 'تفاصيل النشاط التجريبي', durationMinutes: 30 + (rows.length % 3) * 15 },
    });
  }
  return rows.length;
});

await section('quotations + contracts', async () => {
  const q = ['quote-1', 'عرض سعر أنظمة ERP', 'quote-2', 'عرض سعر صيانة سنوية'];
  for (let i = 0; i < q.length; i += 2) {
    await prisma.crmQuotation.upsert({
      where: { id: q[i] }, update: {},
      create: { id: q[i], companyId: COMPANY, title: q[i + 1], form: { total: 250000, currency: CURRENCY, items: 4 }, status: 'SENT' },
    });
  }
  const c = ['contract-1', 'عقد توريد وتنفيذ', 'contract-2', 'عقد صيانة سنوي'];
  for (let i = 0; i < c.length; i += 2) {
    await prisma.crmContract.upsert({
      where: { id: c[i] }, update: {},
      create: { id: c[i], companyId: COMPANY, title: c[i + 1], form: { value: 480000, currency: CURRENCY }, status: 'ACTIVE' },
    });
  }
  return 4;
});

// ---------------------------------------------------------------- accounting
await section('chart of accounts', async () => {
  const rows = [
    ['acc-cash', '1101', 'النقدية بالصندوق', 'ASSET', 'CURRENT_ASSET'],
    ['acc-bank', '1102', 'البنك الأهلي - جاري', 'ASSET', 'CURRENT_ASSET'],
    ['acc-ar', '1201', 'العملاء والمدينون', 'ASSET', 'RECEIVABLE'],
    ['acc-inventory', '1301', 'المخزون', 'ASSET', 'CURRENT_ASSET'],
    ['acc-ap', '2101', 'الموردون والدائنون', 'LIABILITY', 'PAYABLE'],
    ['acc-vat', '2102', 'ضريبة القيمة المضافة', 'LIABILITY', 'TAX'],
    ['acc-capital', '3101', 'رأس المال', 'EQUITY', 'CAPITAL'],
    ['acc-revenue', '4101', 'إيرادات المبيعات', 'INCOME', 'OPERATING'],
    ['acc-service', '4102', 'إيرادات الخدمات', 'INCOME', 'OPERATING'],
    ['acc-returns', '4103', 'مرتجع مبيعات', 'INCOME', 'OPERATING'],
    ['acc-salaries', '5101', 'مصروف الرواتب', 'EXPENSE', 'OPERATING'],
    ['acc-rent', '5102', 'مصروف الإيجارات', 'EXPENSE', 'OPERATING'],
  ];
  for (const [id, code, name, type, subType] of rows) {
    await prisma.account.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, code, name, type, subType, currency: CURRENCY, isActive: true },
    });
  }
  return rows.length;
});

await section('journals', async () => {
  const rows = [['jrn-sales', 'SAL', 'يومية المبيعات'], ['jrn-purchase', 'PUR', 'يومية المشتريات'], ['jrn-bank', 'BNK', 'يومية البنك']];
  for (const [id, code, name] of rows) {
    await prisma.journal.upsert({ where: { id }, update: {}, create: { id, companyId: COMPANY, code, name } });
  }
  return rows.length;
});

await section('company modules', async () => {
  const keys = ['crm', 'tasks', 'hr_core', 'finance', 'projects', 'chat', 'meetings', 'notifications'];
  for (const moduleKey of keys) {
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId: COMPANY, moduleKey } },
      update: { isEnabled: true },
      create: { companyId: COMPANY, moduleKey, isEnabled: true },
    });
  }
  return keys.length;
});

await section('fiscal periods', async () => {
  const periods = [
    ['السنة المالية 2026', new Date('2026-01-01'), new Date('2026-12-31'), false],
    ['السنة المالية 2025', new Date('2025-01-01'), new Date('2025-12-31'), true],
  ];
  for (const [name, startDate, endDate, isClosed] of periods) {
    await prisma.fiscalPeriod.upsert({
      where: { companyId_name: { companyId: COMPANY, name } },
      update: { isClosed },
      create: { companyId: COMPANY, name, startDate, endDate, isClosed },
    });
  }
  return periods.length;
});

await section('journal entries', async () => {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    const id = `je-${i + 1}`;
    const amount = (15000 + i * 5000) * 100;
    await prisma.journalEntry.upsert({
      where: { id }, update: {},
      create: {
        id, companyId: COMPANY, journalId: 'jrn-sales', journalNumber: `JE-2026-${String(i + 1).padStart(4, '0')}`,
        date: day(-20 + i), reference: `INV-2026-01${i}`, memo: 'قيد إيراد مبيعات', createdById: PEOPLE[1].id,
        totalDebit: amount, totalCredit: amount, currency: CURRENCY, status: 'POSTED',
      },
    });
    await prisma.journalItem.upsert({
      where: { id: `ji-${i + 1}-d` }, update: {},
      create: { id: `ji-${i + 1}-d`, companyId: COMPANY, entryId: id, accountId: 'acc-ar', description: 'مدينون - عميل', debit: amount, credit: 0 },
    });
    await prisma.journalItem.upsert({
      where: { id: `ji-${i + 1}-c` }, update: {},
      create: { id: `ji-${i + 1}-c`, companyId: COMPANY, entryId: id, accountId: 'acc-revenue', description: 'إيراد مبيعات', debit: 0, credit: amount },
    });
    n++;
  }
  return `${n} entries, ${n * 2} lines`;
});

await section('invoices', async () => {
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const id = `inv-demo-${i + 1}`;
    // amounts are minor units everywhere in the ledger (piastres)
    const total = (199000 + i * 45000);
    await prisma.invoice.upsert({
      where: { id },
      update: { subTotal: total, totalTax: 0, totalDiscount: 0, grandTotal: total },
      create: {
        id, companyId: COMPANY, invoiceNumber: `INV-2026-01${String(i + 1).padStart(2, '0')}`,
        customerId: 'cust-ahram', customerName: 'مجموعة الأهرام للمقاولات',
        issueDate: day(-30 + i * 5), dueDate: day(0 + i * 5),
        subTotal: total, totalTax: 0, totalDiscount: 0, grandTotal: total,
        amountPaid: i === 0 ? total : 0, currency: CURRENCY, status: i === 0 ? 'PAID' : 'POSTED',
      },
    });
    n++;
  }
  return n;
});

await section('bills', async () => {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const id = `bill-${i + 1}`;
    const total = (42000 + i * 9000) * 100;
    await prisma.bill.upsert({
      where: { id }, update: {},
      create: {
        id, companyId: COMPANY, billNumber: `BILL-2026-${String(i + 1).padStart(4, '0')}`,
        vendorName: ['شركة الأمل للتوريدات', 'مؤسسة النور للخدمات', 'شركة الرواد للتقنية', 'مكتب البيان للمحاسبة'][i],
        issueDate: day(-45 + i * 7), dueDate: day(-15 + i * 7), subTotal: total, totalTax: 0, totalDiscount: 0,
        grandTotal: total, amountPaid: i === 0 ? total : 0, currency: CURRENCY, status: i === 0 ? 'PAID' : 'POSTED',
      },
    });
    n++;
  }
  return n;
});

await section('payments', async () => {
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const id = `pay-${i + 1}`;
    await prisma.payment.upsert({
      where: { id }, update: {},
      create: {
        id, companyId: COMPANY, paymentNumber: `PAY-2026-${String(i + 1).padStart(4, '0')}`,
        type: i === 0 ? 'RECEIPT' : 'PAYMENT', method: 'BANK_TRANSFER', amount: (25000 + i * 10000) * 100,
        currency: CURRENCY, reference: `REF-${1000 + i}`, paidAt: day(-10 + i), createdById: PEOPLE[1].id, status: 'COMPLETED',
      },
    });
    n++;
  }
  return n;
});

await section('vouchers', async () => {
  let n = 0;
  for (let i = 0; i < 2; i++) {
    const id = `vou-${i + 1}`;
    const amount = (12000 + i * 3000) * 100;
    await prisma.voucher.upsert({
      where: { id }, update: {},
      create: {
        id, companyId: COMPANY, voucherNumber: `VCH-2026-${String(i + 1).padStart(4, '0')}`,
        type: i === 0 ? 'RECEIPT' : 'PAYMENT', date: day(-8 + i), reference: `VREF-${2000 + i}`,
        memo: 'سند تجريبي', totalDebit: amount, totalCredit: amount, createdById: PEOPLE[1].id, status: 'POSTED',
      },
    });
    n++;
  }
  return n;
});

await section('products + tax + cost centers + assets', async () => {
  await prisma.taxRate.upsert({ where: { id: 'tax-vat14' }, update: {}, create: { id: 'tax-vat14', companyId: COMPANY, name: 'ضريبة القيمة المضافة 14%', rate: 140000, isDefault: true } });
  const prods = [['prod-1', 'نظام ERP - ترخيص سنوي'], ['prod-2', 'خدمة تركيب وتدريب'], ['prod-3', 'دعم فني شهري'], ['prod-4', 'تطوير مخصص - يوم عمل']];
  for (const [id, name] of prods) {
    await prisma.product.upsert({ where: { id }, update: {}, create: { id, companyId: COMPANY, name, type: 'SERVICE', unitOfMeasure: 'UNIT', salePrice: 5000000, isActive: true } });
  }
  await prisma.costCenter.upsert({ where: { id: 'cc-ops' }, update: {}, create: { id: 'cc-ops', companyId: COMPANY, code: 'CC-OPS', name: 'مركز تكلفة العمليات' } });
  await prisma.costCenter.upsert({ where: { id: 'cc-sales' }, update: {}, create: { id: 'cc-sales', companyId: COMPANY, code: 'CC-SALES', name: 'مركز تكلفة المبيعات' } });
  const assets = [['fa-1', 'سيارة نقل', 850000], ['fa-2', 'أجهزة حاسب', 320000], ['fa-3', 'أثاث مكتبي', 145000]];
  for (const [id, name, cost] of assets) {
    await prisma.fixedAsset.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, assetNumber: id.toUpperCase(), name, purchaseDate: day(-300), purchaseCost: cost * 100, usefulLifeMonths: 60, currentValue: Math.round(cost * 100 * 0.85), status: 'ACTIVE' },
    });
  }
  return 'products 4, cost centers 2, assets 3, tax 1';
});

// ---------------------------------------------------------------- tasks + projects
await section('projects', async () => {
  const rows = [
    ['proj-erp', 'تطبيق نظام ERP - شركة النيل', 'IN_PROGRESS', 45],
    ['proj-warehouse', 'أتمتة المخازن - الأهرام', 'IN_PROGRESS', 70],
    ['proj-crm', 'تطبيق إدارة علاقات العملاء', 'PLANNING', 15],
    ['proj-support', 'عقد الدعم الفني السنوي', 'ACTIVE', 90],
  ];
  for (const [id, name, status, progress] of rows) {
    await prisma.project.upsert({
      where: { id }, update: {},
      create: { id, companyId: COMPANY, name, description: 'مشروع تجريبي للعرض', status, priority: 'HIGH', progress, startDate: day(-60), dueDate: day(90), ownerId: PEOPLE[2].id, createdById: PEOPLE[2].id },
    });
  }
  return rows.length;
});

await section('sprints', async () => {
  const rows = [['sprint-1', 'سبرنت ١ - التأسيس'], ['sprint-2', 'سبرنت ٢ - التكامل']];
  for (let i = 0; i < rows.length; i++) {
    await prisma.sprint.upsert({
      where: { id: rows[i][0] }, update: {},
      create: { id: rows[i][0], companyId: COMPANY, name: rows[i][1], startDate: day(-28 + i * 14), endDate: day(-14 + i * 14), status: i === 0 ? 'COMPLETED' : 'ACTIVE', goal: 'إنجاز حزمة العمل المتفق عليها' },
    });
  }
  return rows.length;
});

await section('tasks + subtasks + time logs + comments', async () => {
  const tasks = [
    ['task-1', 'إعداد مخطط قاعدة البيانات', 'DONE', 'HIGH', 'proj-erp'],
    ['task-2', 'بناء واجهات شاشة العملاء', 'IN_PROGRESS', 'HIGH', 'proj-erp'],
    ['task-3', 'ربط بوابة الدفع', 'IN_PROGRESS', 'URGENT', 'proj-erp'],
    ['task-4', 'اختبار قبول المستخدم', 'TODO', 'MEDIUM', 'proj-erp'],
    ['task-5', 'تركيب أجهزة الباركود', 'DONE', 'HIGH', 'proj-warehouse'],
    ['task-6', 'تدريب فريق المخازن', 'IN_PROGRESS', 'MEDIUM', 'proj-warehouse'],
    ['task-7', 'تجهيز بيئة العرض التجريبي', 'TODO', 'LOW', 'proj-crm'],
    ['task-8', 'مراجعة تقرير الأداء الشهري', 'BLOCKED', 'HIGH', 'proj-support'],
  ];
  for (let i = 0; i < tasks.length; i++) {
    const [id, title, status, priority, projectId] = tasks[i];
    await prisma.departmentTask.upsert({
      where: { id }, update: {},
      create: {
        id, companyId: COMPANY, title, description: 'مهمة تجريبية للعرض', status, priority, type: 'PROJECT',
        assigneeId: PEOPLE[i % PEOPLE.length].id, reporterId: PEOPLE[2].id, estimatedHours: 8 + i * 2, sequenceOrder: i, sprintId: i < 4 ? 'sprint-2' : 'sprint-1',
      },
    });
  }
  // subtasks under task-2
  for (let i = 0; i < 3; i++) {
    await prisma.departmentTask.upsert({
      where: { id: `task-2-sub-${i + 1}` }, update: {},
      create: { id: `task-2-sub-${i + 1}`, companyId: COMPANY, title: `مهمة فرعية ${i + 1}`, parentId: 'task-2', status: 'TODO', priority: 'MEDIUM', type: 'SUBTASK', reporterId: PEOPLE[2].id },
    });
  }
  for (let i = 0; i < 6; i++) {
    await prisma.taskTimeLog.upsert({
      where: { id: `tl-${i + 1}` }, update: {},
      create: { id: `tl-${i + 1}`, companyId: COMPANY, taskId: `task-${(i % 4) + 1}`, userId: PEOPLE[i % PEOPLE.length].id, minutes: 45 + i * 15, hours: 0, description: 'جلسة عمل', date: day(-10 + i) },
    });
  }
  for (let i = 0; i < 4; i++) {
    await prisma.taskComment.upsert({
      where: { id: `tc-${i + 1}` }, update: {},
      create: { id: `tc-${i + 1}`, companyId: COMPANY, taskId: `task-${(i % 4) + 1}`, authorId: PEOPLE[i % PEOPLE.length].id, content: 'تمت المراجعة، جاهز للخطوة التالية' },
    });
  }
  return `${tasks.length} tasks, 3 subtasks, 6 time logs, 4 comments`;
});

// ---------------------------------------------------------------- HR records
await section('attendance', async () => {
  let n = 0;
  for (let d = 0; d < 5; d++) {
    for (let p = 0; p < PEOPLE.length; p++) {
      const id = `att-${d}-${p}`;
      await prisma.attendance.upsert({
        where: { id }, update: {},
        create: {
          id, companyId: COMPANY, employeeId: `emp-${PEOPLE[p].id.slice(4)}`, date: day(-d),
          checkIn: day(-d), checkOut: day(-d), status: d === 2 && p === 3 ? 'LATE' : 'PRESENT', totalHours: 8, lateMinutes: d === 2 && p === 3 ? 25 : 0,
        },
      });
      n++;
    }
  }
  return n;
});

await section('leave requests + balances', async () => {
  const types = ['ANNUAL', 'SICK', 'EMERGENCY', 'UNPAID'];
  for (let i = 0; i < 4; i++) {
    await prisma.leaveRequest.upsert({
      where: { id: `leave-${i + 1}` }, update: {},
      create: {
        id: `leave-${i + 1}`, companyId: COMPANY, employeeId: `emp-${PEOPLE[i].id.slice(4)}`, type: types[i],
        startDate: day(5 + i), endDate: day(7 + i), reason: 'طلب إجازة تجريبي', status: i === 0 ? 'APPROVED' : 'PENDING',
      },
    });
  }
  for (let i = 0; i < PEOPLE.length; i++) {
    await prisma.employeeLeaveBalance.upsert({
      where: { id: `lb-${i + 1}` }, update: {},
      create: { id: `lb-${i + 1}`, companyId: COMPANY, employeeId: `emp-${PEOPLE[i].id.slice(4)}`, leaveType: 'ANNUAL', year: 2026, allocated: 21 * 100, used: i * 100, pending: 0 },
    });
  }
  return '4 leaves, 6 balances';
});

await section('late policies + daily reports', async () => {
  await prisma.attendanceLatePolicy.upsert({
    where: { id: 'late-1' }, update: {},
    create: { id: 'late-1', companyId: COMPANY, enabled: true, standardStartTime: '09:00', gracePeriodMinutes: 15, timezone: 'Africa/Cairo', effectiveFrom: day(-90) },
  });
  for (let i = 0; i < 5; i++) {
    await prisma.dailyReport.upsert({
      where: { id: `dr-${i + 1}` }, update: {},
      create: {
        id: `dr-${i + 1}`, companyId: COMPANY, employeeId: `emp-${PEOPLE[i % PEOPLE.length].id.slice(4)}`,
        employeeName: PEOPLE[i % PEOPLE.length].nameAr, date: day(-i), attendanceId: `att-${i % 5}-${i % PEOPLE.length}`,
        tasksCompleted: [{ title: 'متابعة العملاء' }], tasksInProgress: [{ title: 'إعداد التقرير' }], summary: 'ملخص العمل اليومي',
      },
    });
  }
  return '1 policy, 5 reports';
});

await section('payroll', async () => {
  await prisma.payrollPeriod.upsert({
    where: { id: 'pp-2026-12' }, update: {},
    create: { id: 'pp-2026-12', companyId: COMPANY, name: 'ديسمبر 2026', startDate: new Date('2026-12-01'), endDate: new Date('2026-12-31') },
  });
  await prisma.payrollRun.upsert({
    where: { id: 'prun-2026-12' }, update: {},
    create: { id: 'prun-2026-12', companyId: COMPANY, periodId: 'pp-2026-12', code: 'PAY-2026-12', status: 'DRAFT' },
  });
  let n = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    // salaries are what the employee record holds: 18,000, not 1,800,000
    const gross = 18000 + i * 3500;
    await prisma.payrollPayslip.upsert({
      where: { id: `slip-${i + 1}` }, update: {},
      create: {
        id: `slip-${i + 1}`, companyId: COMPANY, runId: 'prun-2026-12', employeeId: `emp-${PEOPLE[i].id.slice(4)}`,
        employeeNumber: `NK-${String(i + 1).padStart(4, '0')}`, basicSalary: gross, grossTotal: gross, deductionsTotal: Math.round(gross * 0.14), netTotal: Math.round(gross * 0.86), currency: CURRENCY, userId: PEOPLE[i].id,
      },
    });
    grossTotal += gross;
    deductionsTotal += Math.round(gross * 0.14);
    netTotal += Math.round(gross * 0.86);
    n++;
  }
  // the run carries its own totals, so a list read straight from the row is right
  await prisma.payrollRun.update({
    where: { id: 'prun-2026-12' },
    data: { grossTotal, deductionsTotal, netTotal, employeeCount: n, currency: CURRENCY },
  });
  return `${n} payslips`;
});

console.log('\nseed complete. failures:', failures.length);
for (const f of failures) console.log('  -', f);
await prisma.$disconnect();
