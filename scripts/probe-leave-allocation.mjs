// Rule 1-3: first request of a year allocates from the employee's entitlement,
// an unallocated leave type is refused, and an over-balance request is refused.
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
const balances = async (year) => {
  const r = await call('GET', `/hr/leave-balances?employeeId=${EMP}`);
  return (r.body?.data ?? []).filter((b) => b.year === year).map((b) => `${b.leaveType} allocated=${b.allocatedDays} used=${b.usedDays} pending=${b.pendingDays} remaining=${b.remainingDays}`).join(' | ') || '(no row)';
};
const mk = (over) => ({ employeeId: EMP, companyId: COMPANY, type: 'ANNUAL', startDate: '2027-01-11', endDate: '2027-01-13', reason: 'إجازة ٢٠٢٧', ...over });

console.log('2027 before      :', await balances(2027));
const first = await call('POST', '/hr/leave-requests', mk({}));
const f = first.body?.data ?? first.body;
console.log('1st request 2027 ->', first.status, f?.status ?? JSON.stringify(first.body).slice(0, 160));
console.log('2027 after 1st   :', await balances(2027));

const second = await call('POST', '/hr/leave-requests', mk({ startDate: '2027-02-01', endDate: '2027-02-02' }));
const s2 = second.body?.data ?? second.body;
console.log('2nd request 2027 ->', second.status, s2?.status ?? JSON.stringify(second.body).slice(0, 160));
console.log('2027 after 2nd   :', await balances(2027));

const noEntitlement = await call('POST', '/hr/leave-requests', mk({ type: 'SICK' }));
console.log('unallocated type ->', noEntitlement.status, JSON.stringify(noEntitlement.body?.message ?? noEntitlement.body));

const tooMany = await call('POST', '/hr/leave-requests', mk({ startDate: '2027-03-01', endDate: '2027-03-30' }));
console.log('over balance     ->', tooMany.status, JSON.stringify(tooMany.body?.message ?? tooMany.body));
console.log('2027 after over  :', await balances(2027));

const list = await call('GET', '/hr/leave-requests');
const rows = (list.body?.data ?? []).filter((r) => r.startDate?.startsWith('2027'));
const target = rows.find((r) => r.status?.toUpperCase() === 'PENDING');
const appr = await call('PUT', `/hr/leave-requests/${target?.id}`, { status: 'APPROVED' });
const a = appr.body?.data ?? appr.body;
console.log('approve 2027     ->', appr.status, a?.status, 'approvedById', a?.approvedById);
console.log('2027 after appr  :', await balances(2027));
