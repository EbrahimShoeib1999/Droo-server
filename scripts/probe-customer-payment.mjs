// A customer receipt must reach the ledger too (it used to record the money and
// leave the receivable and the bank where they were).
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const invs = (await call('GET', '/finance/invoices')).body?.data ?? [];
const inv = invs.find((i) => String(i.status).toUpperCase() === 'POSTED' && (i.grandTotal - (i.amountPaid ?? 0)) > 0);
if (!inv) { console.log('no posted invoice with an open balance'); process.exit(0); }
const amount = Math.min(inv.grandTotal - (inv.amountPaid ?? 0), 100000);
console.log('invoice', inv.invoiceNumber, 'outstanding', inv.grandTotal - (inv.amountPaid ?? 0));
const pay = await call('POST', '/finance/payments', { companyId: 'cmp-nakheel', invoiceId: inv.id, type: 'RECEIPT', amount, paymentMethod: 'CASH' });
const p = pay.body?.data ?? pay.body;
console.log('POST /finance/payments (receipt) ->', pay.status, JSON.stringify({ paymentNumber: p?.paymentNumber, amount: p?.amount, type: p?.type, createdById: p?.createdById, journalEntryId: p?.journalEntryId }).slice(0, 240));
if (pay.status >= 400) { console.log('  body:', JSON.stringify(pay.body).slice(0, 200)); process.exit(0); }
const je = await call('GET', `/finance/journals/entries/${p?.journalEntryId}`);
const j = je.body?.data ?? je.body;
console.log('journal entry:', j?.journalNumber, j?.status, '|', (j?.items ?? []).map((i) => `${i.account?.code} d${i.debit} c${i.credit}`).join(' | '));
