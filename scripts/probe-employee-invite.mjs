// The hire dialog's shape: POST /hr/employees with an email and no account yet.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const stamp = Date.now();
const email = `hire.probe.${stamp}@nakheel.demo`;
const body = {
  companyId: 'cmp-nakheel',
  email,
  firstName: 'ياسمين',
  lastName: 'فؤاد',
  jobTitle: 'محاسب',
  department: 'المالية',
  permissions: ['people.view'],
  joiningDate: new Date().toISOString(),
  attendanceCheckMode: 'flexible',
  allowRemoteTimer: true,
  employmentStatus: 'ONBOARDING',
  workType: 'remote',
  workMode: 'REMOTE',
  role: 'EMPLOYEE',
};

const created = await call('POST', '/hr/employees', body);
const e = created.body?.data ?? created.body;
console.log('invite ->', created.status, JSON.stringify({ id: e?.id, employeeNumber: e?.employeeNumber, email: e?.email, name: e?.name, jobTitle: e?.jobTitle, employmentStatus: e?.employmentStatus, departmentName: e?.departmentName }));

const list = await call('GET', '/hr/employees');
const rows = list.body?.data?.records ?? list.body?.data ?? [];
const found = rows.find((r) => r.email === email);
console.log('in GET /hr/employees ->', list.status, 'total', rows.length, '| found:', JSON.stringify(found ? { employeeNumber: found.employeeNumber, email: found.email, name: found.name } : null));

const again = await call('POST', '/hr/employees', body);
console.log('same email again ->', again.status, JSON.stringify(again.body?.message ?? again.body));
