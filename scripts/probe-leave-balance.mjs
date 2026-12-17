// Does the balance actually move? Same contract, dates inside the year that has
// an allocation row (2026 for emp-ahmed-hassan).
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const EMP = 'emp-ahmed-hassan';
const bal = async () => {
  const r = await call('GET', `/hr/leave-balances?employeeId=${EMP}`);
  const rows = (r.body?.data ?? r.body ?? []).filter((b) => b.year === 2026 && b.leaveType === 'ANNUAL');
  return rows.map((b) => `allocated=${b.allocated} used=${b.used} pending=${b.pending}`).join(' ');
};

console.log('before      :', await bal());
const created = await call('POST', '/hr/leave-requests', { employeeId: EMP, companyId: 'cmp-nakheel', type: 'ANNUAL', startDate: '2026-12-20', endDate: '2026-12-22', reason: 'إجازة اختبار الرصيد' });
const c = created.body?.data ?? created.body;
console.log('POST ->', created.status, 'id', c?.id, 'status', c?.status, '| body:', JSON.stringify(created.body).slice(0, 240));
console.log('after create:', await bal());
const approved = await call('PUT', `/hr/leave-requests/${c?.id}`, { status: 'APPROVED' });
const a = approved.body?.data ?? approved.body;
console.log('PUT approve ->', approved.status, 'status', a?.status);
console.log('after approve:', await bal());
