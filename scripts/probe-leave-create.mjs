// Answers: does POST /hr/leave-requests work on its own, with what body, what
// does it return, does the balance move, and what does approval return.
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

const before = await call('GET', `/hr/leave-balances?employeeId=${EMP}`);
console.log('balances before ->', before.status, JSON.stringify(before.body?.data ?? before.body).slice(0, 300));

const body = { employeeId: EMP, companyId: COMPANY, type: 'ANNUAL', startDate: '2027-01-11', endDate: '2027-01-13', reason: 'إجازة سنوية' };
const created = await call('POST', '/hr/leave-requests', body);
const c = created.body?.data ?? created.body;
console.log('POST ->', created.status, JSON.stringify({ id: c?.id, status: c?.status, type: c?.type, startDate: c?.startDate, endDate: c?.endDate, employeeName: c?.employeeName ?? c?.employee?.user?.name, approvedById: c?.approvedById }));

const after = await call('GET', `/hr/leave-balances?employeeId=${EMP}`);
console.log('balances after create ->', after.status, JSON.stringify(after.body?.data ?? after.body).slice(0, 300));

// validations
const wrongCompany = await call('POST', '/hr/leave-requests', { ...body, companyId: 'cmp-other' });
console.log('wrong companyId ->', wrongCompany.status, JSON.stringify(wrongCompany.body?.message ?? wrongCompany.body));
const noReason = await call('POST', '/hr/leave-requests', { employeeId: EMP, companyId: COMPANY, type: 'ANNUAL', startDate: '2027-02-01', endDate: '2027-02-02' });
console.log('missing reason ->', noReason.status, JSON.stringify(noReason.body?.message ?? noReason.body));
const badDates = await call('POST', '/hr/leave-requests', { ...body, startDate: '2027-03-05', endDate: '2027-03-01' });
console.log('end before start ->', badDates.status, JSON.stringify(badDates.body?.message ?? badDates.body));
const unknownEmp = await call('POST', '/hr/leave-requests', { ...body, employeeId: 'emp-nope' });
console.log('unknown employee ->', unknownEmp.status, JSON.stringify(unknownEmp.body?.message ?? unknownEmp.body));

// approval by the ADMIN (not the employee's own user)
const approved = await call('PUT', `/hr/leave-requests/${c?.id}`, { status: 'APPROVED' });
const a = approved.body?.data ?? approved.body;
console.log('PUT approve ->', approved.status, JSON.stringify({ status: a?.status, approvedById: a?.approvedById, approvedAt: a?.approvedAt }));

const balancesAfterApprove = await call('GET', `/hr/leave-balances?employeeId=${EMP}`);
console.log('balances after approve ->', balancesAfterApprove.status, JSON.stringify(balancesAfterApprove.body?.data ?? balancesAfterApprove.body).slice(0, 300));

const listed = await call('GET', '/hr/leave-requests');
const rows = listed.body?.data ?? listed.body;
console.log('list ->', listed.status, 'count', Array.isArray(rows) ? rows.length : 'n/a', 'first', JSON.stringify(Array.isArray(rows) ? rows[0] : rows).slice(0, 220));
