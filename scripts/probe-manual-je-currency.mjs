// A manual journal entry names no currency: it must land in the company's
// currency (EGP), not the engine's old hardcoded SAR.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }),
}).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const get = async (p) => (await fetch(API + p, { headers: H })).json();
const post = async (p, body) => {
  const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const journals = await get('/finance/journals');
const jl = journals.data?.records ?? journals.data ?? [];
const journal = jl.find((j) => j.code === 'GEN') ?? jl[0];
const accounts = await get('/finance/accounts?limit=50');
const al = accounts.data?.records ?? accounts.data ?? [];
const debit = al.find((a) => a.type === 'ASSET' && a.isActive !== false);
const credit = al.find((a) => a.type === 'LIABILITY' && a.isActive !== false);
console.log('journal:', journal?.id, journal?.code, '| accounts:', debit?.code, credit?.code);

const created = await post('/finance/journals/entries', {
  journalId: journal?.id,
  date: '2026-12-17',
  reference: 'PROBE-CURRENCY',
  notes: 'currency default probe',
  lines: [
    { accountId: debit?.id, debit: 100000, credit: 0, description: 'probe debit' },
    { accountId: credit?.id, debit: 0, credit: 100000, description: 'probe credit' },
  ],
});
const e = created.body?.data ?? created.body;
console.log('create entry ->', created.status, 'status=' + e?.status, 'currency=' + e?.currency, 'debit=' + e?.totalDebit);
