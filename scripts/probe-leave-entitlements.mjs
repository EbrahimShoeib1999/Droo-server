// Entitlements: company defaults (Egyptian labour law), per-employee override,
// and a 2028 request allocated from the default with no manual setup.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const EMP = 'emp-ahmed-hassan', COMPANY = 'cmp-nakheel';

const policies = await call('GET', '/hr/leave-entitlements/policies');
console.log('GET policies ->', policies.status, JSON.stringify(policies.body?.data ?? policies.body));

const resolved = await call('GET', `/hr/leave-entitlements?employeeId=${EMP}`);
const rows = (resolved.body?.data ?? resolved.body).filter((r) => r.employeeId === EMP);
console.log('GET entitlements (resolved) ->', resolved.status, JSON.stringify(rows.map((r) => `${r.leaveType}=${r.annualDays}d src=${r.source}`)));

// an employee-level override
const set = await call('PUT', '/hr/leave-entitlements', { employeeId: EMP, leaveType: 'ANNUAL', annualDays: 30 });
console.log('PUT employee entitlement ANNUAL=30 ->', set.status, JSON.stringify(set.body?.data ?? set.body));

// a company default change
const policy = await call('PUT', '/hr/leave-entitlements/policies', { leaveType: 'SICK', annualDays: 120 });
console.log('PUT company policy SICK=120 ->', policy.status, JSON.stringify(policy.body?.data ?? policy.body));

// a brand-new employee with no setup at all, then a 2028 request
const balances = async (employeeId, year) => {
  const r = await call('GET', `/hr/leave-balances?employeeId=${employeeId}`);
  return (r.body?.data ?? []).filter((b) => b.year === year).map((b) => `${b.leaveType} allocated=${b.allocatedDays} pending=${b.pendingDays}`).join(' | ') || '(no row)';
};
const NEW = 'emp-sara-nabil';
console.log('2028 before      :', await balances(NEW, 2028));
const req = await call('POST', '/hr/leave-requests', { employeeId: NEW, companyId: COMPANY, type: 'ANNUAL', startDate: '2028-01-10', endDate: '2028-01-12', reason: 'إجازة ٢٠٢٨' });
const r = req.body?.data ?? req.body;
console.log('POST 2028 request ->', req.status, r?.status ?? JSON.stringify(req.body).slice(0, 160));
console.log('2028 after       :', await balances(NEW, 2028));
const ent = await call('GET', `/hr/leave-entitlements?employeeId=${NEW}`);
console.log('resolved for new :', JSON.stringify((ent.body?.data ?? ent.body).filter((x) => x.employeeId === NEW).map((x) => `${x.leaveType}=${x.annualDays}d src=${x.source}`)));
