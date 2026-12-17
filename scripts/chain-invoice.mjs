const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }),
}).then((r) => r.json());
const d = login?.data ?? login;
const token = d.accessToken ?? d.access_token;
const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };

const get = async (p) => (await fetch(API + p, { headers: H })).json();
const post = async (p, body) => {
  const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const tbBefore = await get('/finance/reports/trial-balance?asOf=2026-12-31');
const bsBefore = await get('/finance/reports/balance-sheet?asOf=2026-12-31');
const invs = await get('/finance/invoices');
const rows = invs.data?.records ?? invs.data?.items ?? invs.data ?? [];
const draft = rows.find((r) => r.status === 'DRAFT') ?? rows[0];
console.log('draft invoice:', draft?.id, 'total', draft?.grandTotal, 'status', draft?.status);

const posted = await post(`/finance/documents/invoices/${draft.id}/post`, {});
console.log('post ->', posted.status, JSON.stringify(posted.body).slice(0, 200));

const tbAfter = await get('/finance/reports/trial-balance?asOf=2026-12-31');
const bsAfter = await get('/finance/reports/balance-sheet?asOf=2026-12-31');
const sum = (tb) => (tb.data?.records ?? []).reduce((s, r) => s + (r.debitBalance ?? 0), 0);
console.log('TB debits before/after:', sum(tbBefore), sum(tbAfter), 'delta', sum(tbAfter) - sum(tbBefore));
console.log('TB balanced after:', tbAfter.data?.isBalanced, 'rows', (tbAfter.data?.records ?? []).length);
console.log('BS before:', JSON.stringify({ a: bsBefore.data?.assets, l: bsBefore.data?.liabilities, e: bsBefore.data?.equity, ni: bsBefore.data?.netIncome }));
console.log('BS after :', JSON.stringify({ a: bsAfter.data?.assets, l: bsAfter.data?.liabilities, e: bsAfter.data?.equity, ni: bsAfter.data?.netIncome }));
const rowsAfter = (tbAfter.data?.records ?? []).filter((r) => (r.debitBalance ?? 0) > 0);
console.log('debit accounts:', rowsAfter.map((r) => `${r.accountCode}:${r.debitBalance}`).join(' '));
