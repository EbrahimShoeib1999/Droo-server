import { PrismaClient } from '@prisma/client';
import fs from 'fs';

const prisma = new PrismaClient();
const out = {};
const sample = async (key, fn) => {
  try {
    const row = await fn();
    if (row?.id) out[key] = row.id;
  } catch { /* table empty or absent */ }
};

await sample('companies', () => prisma.company.findFirst({ select: { id: true } }));
await sample('users', () => prisma.user.findFirst({ select: { id: true } }));
await sample('invoices', () => prisma.invoice.findFirst({ select: { id: true } }));
await sample('bills', () => prisma.bill.findFirst({ select: { id: true } }));
await sample('tasks', () => prisma.departmentTask.findFirst({ where: { parentId: null }, select: { id: true } }));
await sample('subtasks', () => prisma.departmentTask.findFirst({ where: { NOT: { parentId: null } }, select: { id: true } }));
await sample('projects', () => prisma.project.findFirst({ select: { id: true } }));
await sample('leads', () => prisma.lead.findFirst({ select: { id: true } }));
await sample('deals', () => prisma.deal.findFirst({ select: { id: true } }));
await sample('customers', () => prisma.customer.findFirst({ select: { id: true } }));
await sample('employees', () => prisma.employee.findFirst({ select: { id: true } }));
await sample('subscriptions', () => prisma.subscription.findFirst({ select: { id: true } }));
await sample('plans', () => prisma.subscriptionPlan.findFirst({ select: { id: true } }));
await sample('accounts', () => prisma.account.findFirst({ select: { id: true } }));
await sample('journals', () => prisma.journalEntry.findFirst({ select: { id: true } }));
await sample('payments', () => prisma.payment.findFirst({ select: { id: true } }));
await sample('vouchers', () => prisma.voucher.findFirst({ select: { id: true } }));
await sample('products', () => prisma.product.findFirst({ select: { id: true } }));
await sample('sprints', () => prisma.sprint.findFirst({ select: { id: true } }));
await sample('leave-requests', () => prisma.leaveRequest.findFirst({ select: { id: true } }));
await sample('attendance', () => prisma.attendance.findFirst({ select: { id: true } }));
await sample('sessions', () => prisma.session.findFirst({ select: { id: true } }));
await sample('modules', () => prisma.moduleCatalog.findFirst({ select: { id: true } }));
await sample('notifications', () => prisma.platformNotification.findFirst({ select: { id: true } }));
await sample('quotations', () => prisma.crmQuotation.findFirst({ select: { id: true } }));
await sample('contracts', () => prisma.crmContract.findFirst({ select: { id: true } }));
await sample('activities', () => prisma.crmActivity.findFirst({ select: { id: true } }));
await sample('pipelines', () => prisma.pipeline.findFirst({ select: { id: true } }));
await sample('daily-reports', () => prisma.dailyReport.findFirst({ select: { id: true } }));
await sample('fixed-assets', () => prisma.fixedAsset.findFirst({ select: { id: true } }));
await sample('cost-centers', () => prisma.costCenter.findFirst({ select: { id: true } }));
await sample('tax-rates', () => prisma.taxRate.findFirst({ select: { id: true } }));
await sample('time-logs', () => prisma.taskTimeLog.findFirst({ select: { id: true } }));
await sample('comments', () => prisma.taskComment.findFirst({ select: { id: true } }));
await sample('payslips', () => prisma.payrollPayslip.findFirst({ select: { id: true } }));
await sample('payroll-runs', () => prisma.payrollRun.findFirst({ select: { id: true } }));
await sample('payroll-periods', () => prisma.payrollPeriod.findFirst({ select: { id: true } }));

fs.writeFileSync('/tmp/id-samples.json', JSON.stringify(out, null, 2));
console.log('sample ids for', Object.keys(out).length, 'collections');
console.log(Object.keys(out).join(', '));
await prisma.$disconnect();
