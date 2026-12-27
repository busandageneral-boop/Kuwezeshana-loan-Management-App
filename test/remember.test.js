// Password sign-in + one-time code, and "remember this device for 30 days".
const os = require('os'), fs = require('fs'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-rem-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_SHOW_CODES: '1', CEO_EMAIL: 'ceo@busanda.co.tz', SECRET_KEY: 'x'.repeat(40), AUTH_RATE_LIMIT: '100000', NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db');
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const { db } = require('../src/db');
let base, server;
test.before(async () => { await require('../src/db').ready; await new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); }); });
test.after(() => server.close());
function client() {
  const jar = new Map(); let csrf = '';
  const call = async (method, url, body) => {
    const headers = { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (csrf) headers['X-KW-CSRF'] = csrf;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v || /Expires=Thu, 01 Jan 1970/.test(c)) jar.delete(k); else jar.set(k, v); }
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
    if (data?.csrf) csrf = data.csrf;
    return { status: r.status, data };
  };
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b ?? {}) };
}
const PW = 'Mikopo2026safe';
const pwLogin = async (c) => { assert.equal((await c.post('/api/auth/password', { identifier: 'ceo@busanda.co.tz', password: PW })).status, 200); return (await c.get('/api/auth/session')).data.user; };
const skipWait = () => db.prepare('UPDATE otps SET created_at = created_at - 120000').run();

test('CEO: code sign-up is complete; a password sign-in needs a code unless the device is remembered', async () => {
  const phone = client();
  const s = await phone.post('/api/auth/code', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_signup', full_name: 'Pius Kazungu', role_requested: 'manager', admin_request: true, password: PW });
  assert.equal((await phone.post('/api/auth/verify', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_signup', code: s.data.dev_code })).status, 200);
  let u = (await phone.get('/api/auth/session')).data.user;
  assert.equal(u.is_ceo, true); assert.equal(u.mfa_ok, true);
  assert.equal((await phone.get('/api/office/dashboard')).status, 200);
  await phone.post('/api/auth/logout');

  u = await pwLogin(phone); assert.equal(u.mfa_ok, false, 'password alone is not enough');
  await skipWait();
  const sent = await phone.post('/api/auth/step/send', {}); assert.equal(sent.data.channel, 'email');
  assert.equal((await phone.post('/api/auth/step/verify', { code: sent.data.dev_code, remember: true })).status, 200);
  assert.equal((await phone.get('/api/office/dashboard')).status, 200);
  await phone.post('/api/auth/logout');

  u = await pwLogin(phone); assert.equal(u.mfa_ok, true, 'remembered device: no code');
  const laptop = client(); assert.equal((await pwLogin(laptop)).mfa_ok, false, 'another device still gets a code');

  await phone.post('/api/auth/logout-all');
  assert.equal((await pwLogin(phone)).mfa_ok, false, 'sign out on all devices forgets the device');
});
