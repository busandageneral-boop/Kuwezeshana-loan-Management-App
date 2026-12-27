// Passkey (fingerprint / face) sign-in and "remember this device", tested with a software authenticator.
const os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-pk-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_SHOW_CODES: '1', CEO_EMAIL: 'ceo@busanda.co.tz', SECRET_KEY: 'x'.repeat(40), AUTH_RATE_LIMIT: '100000', NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db');
const test = require('node:test');
const assert = require('node:assert/strict');
const { isoCBOR } = require('@simplewebauthn/server/helpers');
const app = require('../server');

let base, server, origin;
test.before(async () => { await require('../src/db').ready; await new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; origin = base; ok(); }); }); });
test.after(() => server.close());

/** Browser-like client with a real cookie jar (several cookies). */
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
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b ?? {}), del: (u) => call('DELETE', u), jar, dropSession() { for (const k of [...jar.keys()]) if (k.includes('sid')) jar.delete(k); csrf = ''; } };
}
const b64u = (b) => Buffer.from(b).toString('base64url');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();

/** A minimal software authenticator: P-256 key, user verification always "yes". */
function authenticator() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const credId = crypto.randomBytes(16); let counter = 0;
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
  const rpHash = (rpId) => sha256(Buffer.from(rpId));
  return {
    create(o) {
      const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: o.challenge, origin, crossOrigin: false }));
      const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
      const authData = Buffer.concat([rpHash(o.rp.id), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), len, credId, Buffer.from(cose)]);
      const att = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ['internal'] } };
    },
    get(o, { wrongOrigin } = {}) {
      counter++;
      const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: o.challenge, origin: wrongOrigin || origin, crossOrigin: false }));
      const cnt = Buffer.alloc(4); cnt.writeUInt32BE(counter);
      const authData = Buffer.concat([rpHash(o.rpId), Buffer.from([0x05]), cnt]);
      const signature = crypto.sign('sha256', Buffer.concat([authData, sha256(clientData)]), privateKey);
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(authData), signature: b64u(signature) } };
    },
  };
}

const ceo = client(), phone = authenticator();

test('CEO signs up, then sets up a passkey instead of an authenticator app', async () => {
  const s = await ceo.post('/api/auth/code', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_signup', full_name: 'Amina Busanda', role_requested: 'manager', admin_request: true });
  const v = await ceo.post('/api/auth/verify', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_signup', code: s.data.dev_code });
  assert.equal(v.status, 200); await ceo.get('/api/auth/session');
  assert.equal((await ceo.get('/api/office/meta')).status, 401, 'office closed before the second step');
  const o = await ceo.post('/api/auth/passkey/register-options');
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.equal(o.data.options.authenticatorSelection.userVerification, 'required');
  const r = await ceo.post('/api/auth/passkey/register', { ticket: o.data.ticket, response: phone.create(o.data.options), remember: false });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const sess = (await ceo.get('/api/auth/session')).data.user;
  assert.equal(sess.mfa_ok, true); assert.equal(sess.passkeys, 1); assert.equal(sess.mfa_enabled, true);
  assert.equal((await ceo.get('/api/office/meta')).status, 200, 'office opens after the passkey');
});

test('a challenge works only once', async () => {
  const o = await ceo.post('/api/auth/passkey/options');
  const resp = phone.get(o.data.options);
  assert.equal((await ceo.post('/api/auth/passkey/verify', { ticket: o.data.ticket, response: resp })).status, 200);
  assert.equal((await ceo.post('/api/auth/passkey/verify', { ticket: o.data.ticket, response: resp })).status, 400);
});

test('one tap with the passkey signs the CEO in fully – no code, no app', async () => {
  const fresh = client();
  const o = await fresh.post('/api/auth/passkey/options');
  assert.deepEqual(o.data.options.allowCredentials || [], [], 'no account hint before sign-in');
  const v = await fresh.post('/api/auth/passkey/verify', { ticket: o.data.ticket, response: phone.get(o.data.options), remember: true });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  const u = (await fresh.get('/api/auth/session')).data.user;
  assert.equal(u.is_ceo, true); assert.equal(u.mfa_ok, true);
  assert.equal((await fresh.get('/api/office/meta')).status, 200);

  // remembered device: a later code sign-in skips the second step
  fresh.dropSession();
  const s = await fresh.post('/api/auth/code', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login' });
  const vv = await fresh.post('/api/auth/verify', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login', code: s.data.dev_code }); assert.equal(vv.status, 200, JSON.stringify([s.data, vv.data]));
  const ss = await fresh.get('/api/auth/session'); assert.ok(ss.data.user, JSON.stringify([...fresh.jar.keys()]) + JSON.stringify(ss.data)); assert.equal(ss.data.user.mfa_ok, true, 'remembered device skips step 2');

  // a different device still has to do step 2
  const other = client();
  await require('../src/db').db.prepare('UPDATE otps SET created_at = created_at - 120000').run(); // skip the one-code-per-minute wait
  const s2 = await other.post('/api/auth/code', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login' });
  const v2 = await other.post('/api/auth/verify', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login', code: s2.data.dev_code }); assert.equal(v2.status, 200, JSON.stringify([s2.data, v2.data]));
  assert.equal((await other.get('/api/auth/session')).data.user.mfa_ok, false);
  assert.equal((await other.post('/api/auth/passkey/register-options')).status, 403, 'a code alone cannot add a new passkey');
});

test('wrong website and unknown passkeys are refused', async () => {
  const c = client();
  const o = await c.post('/api/auth/passkey/options');
  assert.equal((await c.post('/api/auth/passkey/verify', { ticket: o.data.ticket, response: phone.get(o.data.options, { wrongOrigin: 'https://kuwezeshana-fake.example' }) })).status, 400);
  const o2 = await c.post('/api/auth/passkey/options');
  assert.equal((await c.post('/api/auth/passkey/verify', { ticket: o2.data.ticket, response: authenticator().get(o2.data.options) })).status, 400);
  assert.equal((await c.get('/api/auth/session')).data.user, null);
});

test('the only passkey cannot be removed; sign out everywhere forgets remembered devices', async () => {
  const list = await ceo.get('/api/auth/passkeys');
  assert.equal(list.data.passkeys.length, 1);
  assert.equal((await ceo.del('/api/auth/passkeys/' + list.data.passkeys[0].id)).status, 400);
  await ceo.post('/api/auth/logout-all');
  const { db } = require('../src/db');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM trusted_devices').get()).n, 0);
});
