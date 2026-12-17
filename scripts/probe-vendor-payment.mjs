// Vendor payment on a posted purchase bill: the reported 500, the ledger side,
// and the accounts the payment is supposed to move.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const rows = async (p) => { const r = await call('GET', p); return r.body?.data?.records ?? r.body?.data ?? []; };
const balanceOf = async (code) => {
  const tb = await call('GET', '/finance/reports/trial-balance?asOf=2026-12-31');
  const row = (tb.body?.data?.records ?? []).find((r) => r.accountCode === code);
  return row ? (row.debitBalance ?? 0) - (row.creditBalance ?? 0) : 0;
};

// a fresh purchase bill with real lines: the seeded ones carry no items, and a
// bill with no items cannot be posted at all
const created = await call('POST', '/finance/bills', {
  billNumber: 'PROBE-BILL-' + Date.now(),
  vendorName: 'مورد اختبار',
  issueDate: '2026-12-17',
  dueDate: '2027-01-16',
  currency: 'EGP',
  items: [
    { description: 'مستلزمات مكتبية', quantity: 1, unitPrice: 300000 },
    { description: 'خدمة صيانة', quantity: 1, unitPrice: 200000 },
  ],
});
const target = created.body?.data ?? created.body;
console.log('created bill ->', created.status, target?.billNumber, 'grandTotal', target?.grandTotal, 'items', (target?.items ?? []).length);
if (!target?.id) { console.log(JSON.stringify(created.body).slice(0, 300)); process.exit(0); }

const posted = await call('POST', `/finance/documents/bills/${target.id}/post`, {});
console.log('post bill ->', posted.status, JSON.stringify(posted.body).slice(0, 160));
console.log('AP 2101 after posting the bill:', await balanceOf('2101'));

const amount = target.grandTotal - (target.amountPaid ?? 0);
const cashBefore = await balanceOf('1101');
const bankBefore = await balanceOf('1102');
const pay = await call('POST', '/finance/payments/vendor', {
  billId: target.id, type: 'PAYMENT', amount, paymentMethod: 'BANK_TRANSFER', reference: 'PROBE-VPAY',
});
const p = pay.body?.data ?? pay.body;
console.log('POST /finance/payments/vendor ->', pay.status, JSON.stringify({ paymentNumber: p?.paymentNumber, amount: p?.amount, type: p?.type, createdById: p?.createdById, journalEntryId: p?.journalEntryId }).slice(0, 260));
if (pay.status >= 400) { console.log('  body:', JSON.stringify(pay.body).slice(0, 240)); process.exit(0); }

const after = (await rows('/finance/bills')).find((b) => b.id === target.id);
console.log('bill amountPaid ->', after?.amountPaid, '(was', target.amountPaid ?? 0, ') status', after?.status);
console.log('AP 2101 after payment :', await balanceOf('2101'));
console.log('cash 1101 before/after:', cashBefore, '->', await balanceOf('1101'));
console.log('bank 1102 before/after:', bankBefore, '->', await balanceOf('1102'));
const tb = await call('GET', '/finance/reports/trial-balance?asOf=2026-12-31');
const rs = tb.body?.data?.records ?? [];
console.log('trial balance balanced:', tb.body?.data?.isBalanced, '| debit', rs.reduce((s, r) => s + (r.debitBalance ?? 0), 0), '| credit', rs.reduce((s, r) => s + (r.creditBalance ?? 0), 0));
const je = await call('GET', `/finance/journals/entries/${p?.journalEntryId}`);
const j = je.body?.data ?? je.body;
console.log('journal entry:', j?.journalNumber, j?.status, 'lines', (j?.items ?? []).map((i) => `${i.account?.code ?? i.accountId} d${i.debit} c${i.credit}`).join(' | '));
