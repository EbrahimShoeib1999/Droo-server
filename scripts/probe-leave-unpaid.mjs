const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const req = await call('POST', '/hr/leave-requests', { employeeId: 'emp-omar-sayed', companyId: 'cmp-nakheel', type: 'UNPAID', startDate: '2028-02-01', endDate: '2028-02-20', reason: 'إجازة بدون أجر' });
console.log('UNPAID 20-day request ->', req.status, (req.body?.data ?? req.body)?.status ?? JSON.stringify(req.body).slice(0, 140));
const b = await call('GET', '/hr/leave-balances?employeeId=emp-omar-sayed');
const rows = (b.body?.data ?? []).filter((x) => x.year === 2028);
console.log('2028 rows for that employee:', JSON.stringify(rows.map((x) => `${x.leaveType} allocated=${x.allocatedDays}`)));
