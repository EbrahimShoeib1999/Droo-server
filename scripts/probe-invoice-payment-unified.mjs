// One visible money path: a receipt recorded from the invoice must post the
// journal entry, land in the receipt list, and refuse deletion once posted.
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
const before = inv.amountPaid ?? 0;
console.log('invoice', inv.invoiceNumber, 'grandTotal', inv.grandTotal, 'amountPaid before', before);
const amount = Math.min(inv.grandTotal - before, 50000);
const pay = await call('POST', `/finance/invoices/${inv.id}/payments`, { amount, paymentMethod: 'CASH', reference: 'probe-unified' });
const p = pay.body?.data ?? pay.body;
console.log('POST /finance/invoices/:id/payments ->', pay.status, JSON.stringify({ id: p?.id, amount: p?.amount, type: p?.type, createdById: p?.createdById, journalEntryId: p?.journalEntryId }).slice(0, 260));
if (pay.status >= 400) { console.log('  body:', JSON.stringify(pay.body).slice(0, 300)); process.exit(0); }
if (p?.journalEntryId) {
  const je = await call('GET', `/finance/journals/entries/${p.journalEntryId}`);
  const j = je.body?.data ?? je.body;
  console.log('journal entry:', j?.journalNumber, j?.status, '|', (j?.items ?? []).map((i) => `${i.account?.code} d${i.debit} c${i.credit}`).join(' | '));
}
const list = await call('GET', `/finance/invoices/${inv.id}/payments`);
const rows = list.body?.data ?? [];
console.log('GET list ->', list.status, 'rows', rows.length, 'contains new receipt:', rows.some((r) => r.id === p?.id));
const after = (await call('GET', `/finance/invoices/${inv.id}`)).body?.data;
console.log('invoice amountPaid after', after?.amountPaid, 'expected', before + amount);
const del = await call('DELETE', `/finance/invoices/${inv.id}/payments/${p?.id}`);
console.log('DELETE posted receipt ->', del.status, JSON.stringify(del.body?.message ?? del.body).slice(0, 160));
