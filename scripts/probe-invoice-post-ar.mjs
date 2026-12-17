const API = 'http://127.0.0.1:3001/api/v1';
const tag = String(Date.now()).slice(-6);
await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: `probe-inv-${tag}@droo.local`, password: 'Probe!Pass#2026', name: 'فاحص فاتورة', companyName: `شركة فاتورة ${tag}` }) });
const loginRes = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `probe-inv-${tag}@droo.local`, password: 'Probe!Pass#2026' }) }).then((r) => r.json());
const d0 = loginRes?.data ?? loginRes;
const H = { Authorization: 'Bearer ' + (d0.accessToken ?? d0.access_token), 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const companyId = (d0.user ?? d0).companyId;
const inv = await call('POST', '/finance/invoices', { companyId, invoiceNumber: `INV-AR-${tag}`, customerName: 'عميل نقدي', issueDate: new Date().toISOString(), items: [{ description: 'خدمة', quantity: 1, unitPrice: 100000, taxRate: 14 }] });
const invRow = inv.body?.data ?? inv.body;
const post = await call('POST', `/finance/documents/invoices/${invRow.id}/post`);
console.log('invoice post ->', post.status, JSON.stringify(post.body?.message ?? post.body).slice(0, 90));
const entries = (await call('GET', '/finance/journals/entries?limit=3')).body?.data?.records ?? [];
for (const e of entries) console.log('  entry', e.journalNumber, '|', e.memo, '|', (e.items ?? []).map((i) => `${i.account?.code} ${i.account?.name} d${i.debit} c${i.credit}`).join(' | '));
const tb = (await call('GET', '/finance/reports/trial-balance')).body?.data;
console.log('trial balance', tb?.isBalanced, tb?.totalDebits, tb?.totalCredits);
const pl = (await call('GET', `/finance/reports/profit-loss?fromDate=${new Date().toISOString().slice(0,10)}&toDate=${new Date().toISOString().slice(0,10)}`)).body?.data;
console.log('P&L revenue', pl?.totalRevenue, JSON.stringify((pl?.revenue ?? []).map((r) => [r.accountCode, r.accountName, r.amount])));
