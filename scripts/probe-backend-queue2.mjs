const API = 'http://127.0.0.1:3001/api/v1';
const creds = JSON.parse(await (await fetch('http://127.0.0.1:3001/api/v1/health')).text().catch(() => '{}') || '{}');
const loginAs = async (email, password) => {
  const r = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const b = await r.json();
  const d = b?.data ?? b;
  return d.accessToken ?? d.access_token;
};
const user = await loginAs('harness.owner@droo.local', 'Harness!Owner#2026');
const adminPw = (await import('node:fs')).readFileSync('/tmp/adminpass', 'utf8').trim();
const admin = await loginAs('admin@droo.local', adminPw);

const call = async (token, p, method = 'GET', body) => {
  const r = await fetch(API + p, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const shape = (b) => {
  const p = b?.data ?? b;
  if (Array.isArray(p)) return `array[${p.length}]`;
  if (p && typeof p === 'object') return `object{${Object.keys(p).slice(0, 8).join(',')}}`;
  return String(p);
};

const id = 'cmxrk74yv001efqrtvcz2xeay';
const t1 = await call(user, `/tasks/${id}/time-logs`, 'POST', { hours: 2, description: 'مراجعة العرض', date: '2026-12-17' });
console.log('POST time-log {hours:2} ->', t1.status, JSON.stringify(t1.body).slice(0, 200));
const t2 = await call(user, `/tasks/${id}/time-logs`);
console.log('time logs now:', shape(t2.body));

for (const p of ['/platform/modules', '/platform/company-modules/cmp-nakheel', '/platform/impersonation', '/platform/analytics', '/platform/health', '/platform/usage', '/platform/onboarding']) {
  const r = await call(admin, p);
  console.log(p, r.status, shape(r.body));
}
