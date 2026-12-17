// A posted credit note must reach the ledger, apply as pure netting (AR moves
// once), keep the trial balance balanced, and refuse cancellation once posted.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const tag = String(Date.now()).slice(-6);
const invs = (await call('GET', '/finance/invoices')).body?.data ?? [];
const inv = invs.find((i) => String(i.status).toUpperCase() === 'POSTED');
if (!inv) { console.log('no posted invoice'); process.exit(0); }
const arBefore = await call('GET', '/finance/accounts');
const arAcc = (arBefore.body?.data ?? []).find((a) => a.code === '1201' || a.code === '1210');
console.log('invoice', inv.invoiceNumber, 'amountPaid', inv.amountPaid, '| AR', arAcc?.code, 'balance before', arAcc?.currentBalance);

const cn = await call('POST', '/finance/credit-notes', {
  companyId: 'cmp-nakheel', creditNoteNumber: 'CN-PROBE-' + tag, invoiceId: inv.id,
  customerId: inv.customerId, customerName: inv.customerName, issueDate: new Date().toISOString(),
  reason: 'probe ledger', subTotal: 100000, totalTax: 14000, totalDiscount: 0, grandTotal: 114000, currency: 'EGP',
  items: [{ description: 'probe return', quantity: 1, unitPrice: 100000, taxRate: 14 }],
});
const cnRow = cn.body?.data ?? cn.body;
console.log('POST /finance/credit-notes ->', cn.status, cnRow?.creditNoteNumber, 'status', cnRow?.status);
const post = await call('POST', `/finance/credit-notes/${cnRow.id}/post`);
const posted = post.body?.data ?? post.body;
console.log('POST post ->', post.status, 'status', posted?.status, 'journalEntryId', posted?.journalEntryId, posted?.journalNumber);
if (posted?.journalEntryId) {
  const je = await call('GET', `/finance/journals/entries/${posted.journalEntryId}`);
  const j = je.body?.data ?? je.body;
  console.log('  entry', j?.journalNumber, j?.status, '|', (j?.items ?? []).map((i) => `${i.account?.code} d${i.debit} c${i.credit}`).join(' | '));
}
const arAfterPost = (await call('GET', '/finance/accounts')).body?.data ?? [];
const ar2 = arAfterPost.find((a) => a.code === (arAcc?.code ?? '1201'));
console.log('AR balance after post', ar2?.currentBalance, '(expect', (arAcc?.currentBalance ?? 0) - 114000, ')');
const apply = await call('POST', `/finance/credit-notes/${cnRow.id}/apply`, { invoiceId: inv.id, amount: 114000 });
const applied = apply.body?.data ?? apply.body;
console.log('POST apply ->', apply.status, 'amountApplied', applied?.amountApplied, 'status', applied?.status);
const arAfterApply = (await call('GET', '/finance/accounts')).body?.data ?? [];
const ar3 = arAfterApply.find((a) => a.code === (arAcc?.code ?? '1201'));
console.log('AR balance after apply', ar3?.currentBalance, '(must equal after-post, netting posts nothing)');
const invAfter = (await call('GET', `/finance/invoices/${inv.id}`)).body?.data;
console.log('invoice amountPaid after apply', invAfter?.amountPaid);
const tb = await call('GET', '/finance/reports/trial-balance');
const t = tb.body?.data ?? tb.body;
const rows = t?.accounts ?? t?.rows ?? t?.lines ?? [];
const dr = rows.reduce((s, r) => s + (r.totalDebit ?? r.debit ?? 0), 0);
const cr = rows.reduce((s, r) => s + (r.totalCredit ?? r.credit ?? 0), 0);
console.log('trial balance ->', tb.status, 'rows', rows.length, 'debit', dr, 'credit', cr, 'balanced', dr === cr);
const cancel = await call('POST', `/finance/credit-notes/${cnRow.id}/cancel`);
console.log('cancel posted note ->', cancel.status, JSON.stringify(cancel.body?.message ?? '').slice(0, 150));
// a post that cannot reach the ledger must leave the note in DRAFT
const cn2 = await call('POST', '/finance/credit-notes', {
  companyId: 'cmp-nakheel', creditNoteNumber: 'CN-PROBE-FAIL-' + tag, invoiceId: inv.id,
  issueDate: new Date().toISOString(), reason: 'probe fail', subTotal: 1000, totalTax: 0, totalDiscount: 0, grandTotal: 1000, currency: 'EGP',
  items: [{ description: 'x', quantity: 1, unitPrice: 1000, taxRate: 0 }],
});
const cn2Row = cn2.body?.data ?? cn2.body;
