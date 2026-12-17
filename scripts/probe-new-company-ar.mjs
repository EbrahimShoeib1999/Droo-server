// A brand-new company: Arabic chart with codes, journals, an open period, and
// every posting path resolves its accounts.
const API = 'http://127.0.0.1:3001/api/v1';
const tag = String(Date.now()).slice(-6);
const reg = await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: `probe-ar-${tag}@droo.local`, password: 'Probe!Pass#2026', name: 'فاحص عربي', companyName: `شركة الفحص العربي ${tag}` }) }).then((r) => r.json());
const email = `probe-ar-${tag}@droo.local`;
const loginRes = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Probe!Pass#2026' }) }).then((r) => r.json());
const d0 = loginRes?.data ?? loginRes;
const token = d0.accessToken ?? d0.access_token ?? d0?.tokens?.accessToken;
if (!token) { console.log('login failed', JSON.stringify(loginRes).slice(0, 200)); process.exit(0); }
const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const me = d0.user ?? d0;
const companyId = me.companyId ?? d0.companyId ?? (await call('GET', '/companies/current')).body?.data?.id;
console.log('company', companyId);
const accounts = (await call('GET', '/finance/accounts')).body?.data ?? [];
console.log('accounts', accounts.length, '| sample:', accounts.slice(0, 4).map((a) => `${a.code} ${a.name}`).join(' / '));
const ret = accounts.find((a) => a.code === '4103');
console.log('4103:', ret ? `${ret.code} ${ret.name}` : 'MISSING');
const journals = (await call('GET', '/finance/journals')).body?.data ?? [];
console.log('journals', journals.length, journals.map((j) => `${j.code} ${j.name}`).join(' / '));
const periods = (await call('GET', '/finance/periods')).body?.data ?? [];
console.log('periods', Array.isArray(periods) ? periods.length : JSON.stringify(periods).slice(0, 80), JSON.stringify(periods?.[0] ?? {}).slice(0, 120));
const inv = await call('POST', '/finance/invoices', { companyId, invoiceNumber: `INV-AR-${tag}`, customerName: 'عميل نقدي', issueDate: new Date().toISOString(), items: [{ description: 'خدمة', quantity: 1, unitPrice: 100000, taxRate: 14 }] });
const invRow = inv.body?.data ?? inv.body;
console.log('invoice create ->', inv.status, invRow?.invoiceNumber, 'grandTotal', invRow?.grandTotal);
const post = await call('POST', `/finance/invoices/${invRow.id}/post`);
const postedInv = post.body?.data ?? post.body;
console.log('invoice post ->', post.status, postedInv?.status);
const pay = await call('POST', `/finance/payments`, { companyId, invoiceId: invRow.id, type: 'RECEIPT', amount: 50000, paymentMethod: 'CASH' });
const payRow = pay.body?.data ?? pay.body;
console.log('receipt ->', pay.status, payRow?.paymentNumber);
const cn = await call('POST', '/finance/credit-notes', { companyId, creditNoteNumber: `CN-AR-${tag}`, issueDate: new Date().toISOString(), reason: 'فحص', subTotal: 20000, totalTax: 2800, totalDiscount: 0, grandTotal: 22800, currency: 'SAR', items: [{ description: 'مرتجع', quantity: 1, unitPrice: 20000, taxRate: 14 }] });
const cnRow = cn.body?.data ?? cn.body;
const cnPost = await call('POST', `/finance/credit-notes/${cnRow.id}/post`);
console.log('credit note post ->', cnPost.status, (cnPost.body?.data ?? cnPost.body)?.status);
const entries = (await call('GET', '/finance/journals/entries?limit=5')).body?.data?.records ?? [];
for (const e of entries) console.log('  entry', e.journalNumber, '|', e.memo, '|', (e.items ?? []).map((i) => `${i.account?.code} ${i.account?.name} d${i.debit} c${i.credit}`).join(' | '));
const tb = (await call('GET', '/finance/reports/trial-balance')).body?.data;
console.log('trial balance', tb?.isBalanced, tb?.totalDebits, tb?.totalCredits);
