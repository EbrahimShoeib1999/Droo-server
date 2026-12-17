// Proves the P&L classifies 41xx sales revenue as operating revenue, and that
// totalRevenue is the sum of the revenue lines the ledger holds for the period.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token) };
const get = async (p) => (await fetch(API + p, { headers: H })).json();

const pl = await get('/finance/reports/profit-loss?fromDate=2026-01-01&toDate=2026-12-31');
const x = pl.data ?? pl;
console.log('totalRevenue:', x.totalRevenue, '| revenue lines:', JSON.stringify((x.revenue ?? []).map((r) => `${r.accountCode} ${r.accountName} ${r.amount}`)));
console.log('otherIncome:', JSON.stringify((x.otherIncome ?? []).map((r) => `${r.accountCode} ${r.amount}`)), '| totalOtherIncome:', x.totalOtherIncome);
console.log('cogs:', x.totalCogs, '| operatingExpenses:', x.totalOperatingExpenses, '| netProfit:', x.netProfit);

const tb = await get('/finance/reports/trial-balance?asOf=2026-12-31');
const rows = (tb.data?.records ?? []).filter((r) => r.accountCode === '4101');
console.log('trial balance 4101:', JSON.stringify(rows.map((r) => ({ code: r.accountCode, debit: r.debitBalance, credit: r.creditBalance }))));

const bs = await get('/finance/reports/balance-sheet?asOf=2026-12-31');
const b = bs.data ?? bs;
console.log('balance sheet: assets', b.assets, 'liabilities', b.liabilities, 'equity', b.equity, 'netIncome', b.netIncome, 'balanced', b.assets === b.liabilities + b.equity + b.netIncome);
