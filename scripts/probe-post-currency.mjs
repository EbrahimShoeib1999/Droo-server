// Proves the two defects the workflow tester reported on the invoice post:
// the ledger currency (was SAR on an EGP invoice) and the response snapshot
// (was the pre-post DRAFT row).
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }),
}).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const get = async (p) => (await fetch(API + p, { headers: H })).json();
const post = async (p, body) => {
  const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const company = await get('/companies/current');
console.log('company currency:', company?.data?.defaultCurrency ?? company?.defaultCurrency);

const customers = await get('/finance/customers?limit=5');
const customerId = (customers.data?.records ?? customers.data ?? [])[0]?.id;
console.log('customer:', customerId);

const created = await post('/finance/invoices', {
  invoiceNumber: 'PROBE-' + Date.now(),
  customerId,
  issueDate: '2026-12-17',
  dueDate: '2027-01-16',
  currency: 'EGP',
  items: [{ description: 'استشارات', quantity: 2, unitPrice: 150000, taxRate: 1400 }],
});
console.log('create invoice ->', created.status, JSON.stringify(created.body).slice(0, 240));
const invoiceId = created.body?.data?.id;
if (!invoiceId) process.exit(0);

const posted = await post(`/finance/documents/invoices/${invoiceId}/post`, {});
const body = posted.body?.data ?? posted.body;
console.log('post ->', posted.status);
console.log('response: status=' + body?.status + ' currency=' + body?.currency + ' postedAt=' + body?.postedAt + ' postedById=' + body?.postedById + ' number=' + body?.journalNumber);
console.log('posting block:', JSON.stringify(body?.posting ?? {}).slice(0, 200));

const inv = await get(`/finance/invoices/${invoiceId}`);
const invRow = inv.data?.data ?? inv.data;
console.log('invoice now:', invRow?.status, 'journalEntryId', invRow?.journalEntryId, 'currency', invRow?.currency, 'grandTotal', invRow?.grandTotal);
