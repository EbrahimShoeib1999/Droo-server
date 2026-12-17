const API = 'http://127.0.0.1:3001/api/v1';
const d = (await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) })).json()).data;
for (const p of ['/crm/notifications/unread-count', '/crm/notifications/user-info', '/crm/notifications/admins', '/crm/notifications/nope-1']) {
  const r = await fetch(API + p, { headers: { Authorization: 'Bearer ' + d.accessToken } });
  console.log(p, r.status, (await r.text()).slice(0, 110));
}
