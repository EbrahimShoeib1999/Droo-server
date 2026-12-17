// An account may not be created carrying a balance; balances come from entries.
const API = 'http://127.0.0.1:3001/api/v1';
const login = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'harness.owner@droo.local', password: 'Harness!Owner#2026' }) }).then((r) => r.json());
const d = login?.data ?? login;
const H = { Authorization: 'Bearer ' + (d.accessToken ?? d.access_token), 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const tag = Date.now().toString().slice(-6);
const withBal = await call('POST', '/finance/accounts', { code: '99' + tag, name: 'Probe opening ' + tag, type: 'ASSET', currentBalance: 5000 });
console.log('create with currentBalance 5000 ->', withBal.status, JSON.stringify(withBal.body?.message ?? '').slice(0, 140));
const zero = await call('POST', '/finance/accounts', { code: '98' + tag, name: 'Probe zero ' + tag, type: 'ASSET', currentBalance: 0 });
const acc = zero.body?.data ?? zero.body;
console.log('create with currentBalance 0 ->', zero.status, 'balance', acc?.currentBalance);
