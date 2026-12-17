import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const company = 'cmp-nakheel';
const BASE = 'http://127.0.0.1:3001/api/v1';

const login = await fetch(BASE + '/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }),
}).then((r) => r.json());
const token = login?.data?.accessToken ?? login?.accessToken;

const get = async (path) => {
  const res = await fetch(BASE + path, { headers: { Authorization: 'Bearer ' + token } });
  const body = await res.json();
  return { status: res.status, body };
};

// ---- ground truth straight from the posted lines ----
const items = await p.journalItem.findMany({
  where: { companyId: company, entry: { status: 'POSTED', deletedAt: null } },
  include: { entry: { select: { date: true } } },
});
let dbDebit = 0, dbCredit = 0;
const byAccount = new Map();
for (const it of items) {
  dbDebit += it.debit;
  dbCredit += it.credit;
  const cur = byAccount.get(it.accountId) ?? { d: 0, c: 0 };
  cur.d += it.debit; cur.c += it.credit;
  byAccount.set(it.accountId, cur);
}

// ---- the three API reports ----
const tb = await get('/finance/reports/trial-balance?asOf=2026-12-31');
const bs = await get('/finance/reports/balance-sheet?asOf=2026-12-31');
const accounts = await p.account.findMany({ where: { companyId: company }, select: { id: true, code: true, type: true } });

const tbRows = tb.body?.data?.records ?? [];
const apiDebit = tbRows.reduce((s, r) => s + (r.debitBalance ?? 0), 0);
const apiCredit = tbRows.reduce((s, r) => s + (r.creditBalance ?? 0), 0);

// per-account general ledger, summed, for the same period
let glDebit = 0, glCredit = 0;
for (const a of accounts) {
  const gl = await get(`/finance/reports/general-ledger?accountId=${a.id}&fromDate=2026-01-01&toDate=2026-12-31`);
  const entries = gl.body?.data?.entries ?? [];
  for (const e of entries) { glDebit += e.debit ?? 0; glCredit += e.credit ?? 0; }
}

const bsData = bs.body?.data ?? {};
console.log('HTTP', tb.status, bs.status);
console.log('TB rows', tbRows.length, 'currency', tb.body?.data?.currency);
console.log('TB totalDebits/credits', tb.body?.data?.totalDebits, tb.body?.data?.totalCredits, 'isBalanced', tb.body?.data?.isBalanced);
console.log('DB posted lines: debit', dbDebit, 'credit', dbCredit, 'items', items.length);
console.log('API TB sums:     debit', apiDebit, 'credit', apiCredit);
console.log('GL per-account:  debit', glDebit, 'credit', glCredit);
console.log('BS flat: assets', bsData.assets, 'liabilities', bsData.liabilities, 'equity', bsData.equity, 'netIncome', bsData.netIncome, 'currency', bsData.currency);
console.log('BS identity assets - liabilities - equity =', (bsData.assets ?? 0) - (bsData.liabilities ?? 0) - (bsData.equity ?? 0), 'vs netIncome', bsData.netIncome);
console.log('AGREE debit?', dbDebit === apiDebit && dbDebit === glDebit, '| credit?', dbCredit === apiCredit && dbCredit === glCredit);
await p.$disconnect();
