const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const token = d.accessToken ?? d.access_token;
const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const id = 'cmxrk74yv001efqrtvcz2xeay';

const post = async (p, body) => {
  const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const get = async (p) => { const r = await fetch(API + p, { headers: H }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

console.log('time logs before:', JSON.stringify((await get(`/tasks/${id}/time-logs`)).body).slice(0, 200));
const created = await post(`/tasks/${id}/time-logs`, { minutes: 120, description: 'مراجعة العرض', date: '2026-12-17' });
console.log('POST time-log ->', created.status, JSON.stringify(created.body).slice(0, 300));
const after = await get(`/tasks/${id}/time-logs`);
console.log('time logs after:', JSON.stringify(after.body).slice(0, 300));

// empty-payload endpoints from the harness, checked with real data present
for (const p of ['/chat/conversations', '/chat/channels/public', '/chat/presence', '/crm/notifications', '/platform/modules', '/platform/company-modules/cmp-nakheel', '/platform/impersonation']) {
  const r = await get(p);
  const payload = r.body?.data ?? r.body;
  const shape = Array.isArray(payload) ? `array[${payload.length}]` : payload && typeof payload === 'object' ? `object{${Object.keys(payload).slice(0, 6).join(',')}}` : String(payload);
  console.log(p, r.status, shape);
}
