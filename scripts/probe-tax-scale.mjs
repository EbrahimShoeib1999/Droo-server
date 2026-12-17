// What GET /finance/tax-rates returns after the scale fix, and what the invoice
// calculation does with 3,000 EGP at 14% for each scale a caller might send.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const get = async (p) => (await fetch(API + p, { headers: H })).json();
const post = async (p, body) => {
  const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const rates = await get('/finance/tax-rates');
const rows = rates.data?.records ?? rates.data ?? [];
console.log('GET /finance/tax-rates ->', JSON.stringify(rows.map((r) => ({ name: r.name, rate: r.rate, isDefault: r.isDefault }))));

for (const taxRate of [14, 140000]) {
  const inv = await post('/finance/invoices', {
    invoiceNumber: 'TAX-' + taxRate + '-' + Date.now(),
    issueDate: '2026-12-17',
    dueDate: '2027-01-16',
    currency: 'EGP',
    items: [{ description: 'خدمة', quantity: 1, unitPrice: 300000, taxRate }],
  });
  const body = inv.body?.data ?? inv.body;
  console.log(`item.taxRate=${taxRate} -> ${inv.status} subTotal=${body?.subTotal} totalTax=${body?.totalTax} grandTotal=${body?.grandTotal}` +
    (inv.status >= 400 ? ' ' + JSON.stringify(inv.body).slice(0, 120) : ''));
}
