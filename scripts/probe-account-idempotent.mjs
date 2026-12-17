// Contract probe for POST /finance/accounts:
// 201 = created, 200 = same code+type already existed, 409 = code belongs to another type.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const post = async (body) => {
  const r = await fetch(API + '/finance/accounts', { method: 'POST', headers: H, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const code = 'PROBE-' + Date.now().toString().slice(-6);
const first = await post({ code, name: 'حساب اختبار', type: 'EXPENSE' });
const firstId = first.body?.data?.id ?? first.body?.id;
console.log('first  ->', first.status, 'id', firstId, 'currency', first.body?.data?.currency ?? first.body?.currency);

const again = await post({ code, name: 'حساب اختبار', type: 'EXPENSE' });
const againId = again.body?.data?.id ?? again.body?.id;
console.log('retry  ->', again.status, 'id', againId, 'same id as first:', againId === firstId);

const clash = await post({ code, name: 'حساب اختبار', type: 'LIABILITY' });
console.log('clash  ->', clash.status, JSON.stringify(clash.body).slice(0, 160));
