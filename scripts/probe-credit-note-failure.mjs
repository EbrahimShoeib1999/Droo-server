// If the ledger refuses the entry, the note must stay DRAFT with no entry left
// behind, and a posted note must refuse cancellation.
const API = 'http://127.0.0.1:3001/api/v1';
const DB = 'postgresql://postgres:postgres@127.0.0.1:5433/darrow_dev';
const { execSync } = await import('node:child_process');
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const psql = (sql) => execSync(`psql "${DB}" -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const tag = String(Date.now()).slice(-6);
const mk = async (n) => {
  const cn = await call('POST', '/finance/credit-notes', { companyId: 'cmp-nakheel', creditNoteNumber: n, issueDate: new Date().toISOString(), reason: 'probe', subTotal: 5000, totalTax: 0, totalDiscount: 0, grandTotal: 5000, currency: 'EGP', items: [{ description: 'x', quantity: 1, unitPrice: 5000, taxRate: 0 }] });
  return cn.body?.data ?? cn.body;
};
// 1. posted but not applied -> cancel refused because it is in the ledger
const a = await mk('CN-FAIL-A-' + tag);
const pa = await call('POST', `/finance/credit-notes/${a.id}/post`);
console.log('post A ->', pa.status, (pa.body?.data ?? pa.body)?.status);
const ca = await call('POST', `/finance/credit-notes/${a.id}/cancel`);
console.log('cancel posted (not applied) ->', ca.status, JSON.stringify(ca.body?.message ?? '').slice(0, 130));
// 2. ledger refuses: deactivate the sales journal, post, restore
const before = Number(psql("SELECT count(*) FROM \\\"JournalEntry\\\""));
psql("UPDATE \\\"Journal\\\" SET \\\"isActive\\\" = false WHERE code = 'SAL' AND \\\"companyId\\\" = 'cmp-nakheel'");
const b = await mk('CN-FAIL-B-' + tag);
const pb = await call('POST', `/finance/credit-notes/${b.id}/post`);
console.log('post B with no active sales journal ->', pb.status, JSON.stringify(pb.body?.message ?? '').slice(0, 120));
psql("UPDATE \\\"Journal\\\" SET \\\"isActive\\\" = true WHERE code = 'SAL' AND \\\"companyId\\\" = 'cmp-nakheel'");
const after = Number(psql("SELECT count(*) FROM \\\"JournalEntry\\\""));
const state = psql(`SELECT status || '|' || COALESCE("journalEntryId", 'none') FROM \\\"CreditNote\\\" WHERE id = '${b.id}'`);
console.log('note B state after failed post ->', state, '| journal entries', before, '->', after);
