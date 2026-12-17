// Every list/report bound that takes a date must include the whole of that day.
// Each call below asks for "up to today" and must see something recorded today.
const API = 'http://127.0.0.1:3001/api/v1';
const login = async (email, password) => {
  const r = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((x) => x.json());
  const d = r?.data ?? r; return { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
};
const H = await login('harness.owner@droo.local', 'Harness!Owner#2026');
const adminPass = (await import('node:fs')).readFileSync('/tmp/adminpass', 'utf8').trim();
const HA = await login('admin@droo.local', adminPass);
const today = new Date().toISOString().slice(0, 10);
const get = async (path, headers = H) => {
  const r = await fetch(API + path, { headers });
  const b = await r.json().catch(() => ({}));
  return { status: r.status, data: b?.data ?? b };
};
const count = (d) => Array.isArray(d) ? d.length : (d?.records?.length ?? d?.rows?.length ?? d?.items?.length ?? (d ? Object.keys(d).length : 0));
const cases = [
  ['GET /finance/reports/trial-balance', `/finance/reports/trial-balance?asOfDate=${today}`, (d) => `${d?.records?.length} accounts, balanced=${d?.isBalanced}`],
  ['GET /finance/reports/profit-loss', `/finance/reports/profit-loss?fromDate=${today}&toDate=${today}`, (d) => `revenue=${d?.totalRevenue}`],
  ['GET /finance/reports/balance-sheet', `/finance/reports/balance-sheet?asOfDate=${today}`, (d) => `assets=${d?.totalAssets}`],
  ['GET /finance/reports/general-ledger', `/finance/reports/general-ledger?accountId=acc-ar&fromDate=${today}&toDate=${today}`, (d) => `${count(d)} lines`],
  ['GET /finance/journals/entries', `/finance/journals/entries?fromDate=${today}&toDate=${today}`, (d) => `${d?.records?.length}/${d?.total}`],
  ['GET /finance/payments', `/finance/payments?fromDate=${today}&toDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /finance/bills', `/finance/bills?fromDate=${today}&toDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /finance/credit-notes', `/finance/credit-notes?fromDate=${today}&toDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /finance/vouchers', `/finance/vouchers?fromDate=${today}&toDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /finance/bank-reconciliation', `/finance/bank-reconciliation?fromDate=${today}&toDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /hr/daily-reports', `/hr/daily-reports?startDate=${today}&endDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /audit', `/audit?startDate=${today}&endDate=${today}`, (d) => `${count(d)} rows`],
  ['GET /platform/analytics', `/platform/analytics?from=${today}&to=${today}`, (d) => JSON.stringify(d).slice(0, 90), HA],
];
for (const [label, path, describe, headers] of cases) {
  const { status, data } = await get(path, headers);
  console.log(label.padEnd(42), status, status === 200 ? describe(data) : JSON.stringify(data).slice(0, 90));
}
