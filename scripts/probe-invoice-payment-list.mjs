const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (m, p) => { const r = await fetch(API + p, { method: m, headers: H }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const invs = (await call('GET', '/finance/invoices')).body?.data ?? [];
const inv = invs.find((i) => i.invoiceNumber === 'PROBE-1797520029247');
const all = await call('GET', '/finance/invoices/payments');
const rows = all.body?.data ?? [];
console.log('GET /finance/invoices/payments ->', all.status, 'rows', rows.length);
console.log('sources', JSON.stringify([...new Set(rows.map((r) => r.source))]));
const one = await call('GET', `/finance/invoices/payments?invoiceId=${inv.id}`);
const mine = one.body?.data ?? [];
console.log('filtered ->', one.status, 'rows', mine.length, mine.map((r) => `${r.paymentNumber ?? r.id} ${r.amount} ${r.source} je=${r.journalEntryId ? 'yes' : 'no'}`).join(' | '));
