// The hire dialog's permissions field has to become a real grant.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const base = {
  companyId: 'cmp-nakheel',
  firstName: 'سلمى', lastName: 'منصور', jobTitle: 'منسق مالي',
  department: 'المالية', joiningDate: new Date().toISOString(),
  attendanceCheckMode: 'flexible', allowRemoteTimer: true,
  employmentStatus: 'ONBOARDING', workType: 'remote', workMode: 'REMOTE', role: 'EMPLOYEE',
};

// EMPLOYEE does not hold finance.reports.export; ask for it explicitly
const extra = 'finance.reports.export';
const email = `perm.probe.${Date.now()}@nakheel.demo`;
const created = await call('POST', '/hr/employees', { ...base, email, permissions: [extra, extra] });
const e = created.body?.data ?? created.body;
console.log('invite with extra permission ->', created.status, 'employee', e?.employeeNumber);

const list = await call('GET', '/hr/employees');
const rows = list.body?.data?.records ?? list.body?.data ?? [];
const row = rows.find((r) => r.email === email);
const userId = row?.userId ?? row?.user?.id ?? e?.userId;
const eff = await call('GET', `/permissions/users/${userId}/effective`);
const x = eff.body?.data ?? eff.body;
console.log('effective ->', eff.status, 'role', x?.role, '| custom:', JSON.stringify(x?.customPermissions));
console.log('  role grants:', (x?.rolePermissions ?? []).length, '| total (deduped):', (x?.permissions ?? []).length,
  '| extra present:', (x?.permissions ?? []).includes(extra), '| no duplicates:', new Set(x?.permissions ?? []).size === (x?.permissions ?? []).length);

const bad = await call('POST', '/hr/employees', { ...base, email: `bad.${Date.now()}@nakheel.demo`, permissions: ['not.a.real.atom'] });
console.log('unknown permission ->', bad.status, JSON.stringify(bad.body?.message ?? bad.body).slice(0, 150));
