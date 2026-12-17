const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token) };
const get = async (p) => (await fetch(API + p, { headers: H })).json();
const tb = await get('/finance/reports/trial-balance?asOf=2026-12-31');
const bs = await get('/finance/reports/balance-sheet?asOf=2026-12-31');
const rows = tb.data?.records ?? [];
console.log('TB rows', rows.length, 'balanced', tb.data?.isBalanced, 'debitSum', rows.reduce((s, r) => s + (r.debitBalance ?? 0), 0), 'creditSum', rows.reduce((s, r) => s + (r.creditBalance ?? 0), 0));
console.log('BS', JSON.stringify({ assets: bs.data?.assets, liabilities: bs.data?.liabilities, equity: bs.data?.equity, netIncome: bs.data?.netIncome, isBalanced: bs.data?.isBalanced }));
const currencies = await get('/finance/journals/entries?limit=5');
const e = (currencies.data?.records ?? currencies.data ?? []).slice(0, 5).map((x) => `${x.journalNumber}:${x.currency}:${x.status}`);
console.log('latest entries:', e.join(' '));
