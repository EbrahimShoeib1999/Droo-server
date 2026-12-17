const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const user = d.accessToken ?? d.access_token;
const adminPw = (await import('node:fs')).readFileSync('/tmp/adminpass', 'utf8').trim();
const adminLogin = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@droo.local', password: adminPw }) }).then((r) => r.json());
const admin = (adminLogin?.data ?? adminLogin).accessToken;

const get = async (token, p) => { const r = await fetch(API + p, { headers: { Authorization: 'Bearer ' + token } }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

const pl = await get(user, '/finance/reports/profit-loss?fromDate=2026-01-01&toDate=2026-12-31');
const pld = pl.body?.data ?? {};
console.log('P&L', pl.status, JSON.stringify({ revenue: pld.totalRevenue, cogs: pld.totalCogs, opex: pld.totalOperatingExpenses, net: pld.netProfit, other: pld.totalOtherIncome, fin: pld.totalFinanceCosts }));
const tb = await get(user, '/finance/reports/trial-balance?asOf=2026-12-31');
const rows = tb.body?.data?.records ?? [];
console.log('TB accounts:', rows.map((r) => `${r.accountCode} ${r.accountType} D${r.debitBalance} C${r.creditBalance}`).join(' | '));

const an = await get(admin, '/platform/analytics');
const anD = an.body?.data ?? {};
console.log('analytics', an.status, JSON.stringify(anD.kpis ?? anD).slice(0, 300));
const health = await get(admin, '/platform/health');
console.log('health', health.status, JSON.stringify(health.body?.data ?? {}).slice(0, 250));
