const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }),
}).then((r) => r.json());
const d = login?.data ?? login;
const token = d.accessToken ?? d.access_token;
const get = async (p) => {
  const r = await fetch(API + p, { headers: { Authorization: 'Bearer ' + token } });
  return { status: r.status, body: await r.json() };
};
const lr = await get('/hr/leave-requests');
console.log('/hr/leave-requests', lr.status, JSON.stringify(lr.body).slice(0, 700));
const perf = await get('/performance-cycles');
console.log('/performance-cycles', perf.status, JSON.stringify(perf.body).slice(0, 400));
