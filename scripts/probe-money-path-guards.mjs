// After unification: the overpayment guard must count receipts from either
// path, and a posted receipt cannot be cancelled without a reversal.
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
const inv = invs.find((i) => i.invoiceNumber === 'PROBE-1797520029247');
if (!inv) { console.log('probe invoice missing'); process.exit(0); }
const paid = inv.amountPaid ?? 0;
const remaining = inv.grandTotal - paid;
console.log('invoice', inv.invoiceNumber, 'paid', paid, 'remaining', remaining);
const over = await call('POST', `/finance/invoices/${inv.id}/payments`, { amount: remaining + 1000, paymentMethod: 'CASH' });
console.log('overpayment via invoice route ->', over.status, JSON.stringify(over.body?.message ?? over.body).slice(0, 160));
const over2 = await call('POST', '/finance/payments', { companyId: 'cmp-nakheel', invoiceId: inv.id, type: 'RECEIPT', amount: remaining + 1000, paymentMethod: 'CASH' });
console.log('overpayment via /finance/payments ->', over2.status, JSON.stringify(over2.body?.message ?? over2.body).slice(0, 160));
const rows = (await call('GET', `/finance/invoices/${inv.id}/payments`)).body?.data ?? [];
const posted = rows.find((r) => r.journalEntryId);
if (posted) {
  const c = await call('POST', `/finance/payments/${posted.id}/cancel`);
  console.log('cancel posted receipt ->', c.status, JSON.stringify(c.body?.message ?? c.body).slice(0, 160));
}
