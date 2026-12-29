// End-to-end test of the backend: run with `npm test`. Uses a throw-away database.
const os = require('os'), fs = require('fs'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-test-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_SHOW_CODES: '1', CEO_EMAIL: 'ceo@busanda.co.tz', SECRET_KEY: 'x'.repeat(40), AUTH_RATE_LIMIT: '100000', NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db'); // npm run test:libsql (the engine Turso uses)
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const { totpAt } = require('../src/auth');
const { db } = require('../src/db');

let base, server;
test.before(async () => { await require('../src/db').ready; await new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); }); });
test.after(() => server.close());

/** A browser-like client with its own cookie and CSRF token. */
function client() {
  let cookie = '', csrf = '';
  const call = async (method, url, body, { form, origin } = {}) => {
    const headers = { Cookie: cookie };
    if (csrf) headers['X-KW-CSRF'] = csrf;
    if (origin) headers.Origin = origin;
    let payload;
    if (body instanceof FormData) payload = body; else if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers, body: payload });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0].includes('=;') || /Expires=Thu, 01 Jan 1970/.test(sc) ? '' : sc.split(';')[0];
    const ct = r.headers.get('content-type') || ''; const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
    if (data && data.csrf) csrf = data.csrf;
    return { status: r.status, data };
  };
  return { get: (u) => call('GET', u), post: (u, b, o) => call('POST', u, b, o), put: (u, b) => call('PUT', u, b), setCsrf: (c) => { csrf = c; }, get csrf() { return csrf; } };
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const file = (type, buf = PNG, name = 'a.png') => { const f = new FormData(); f.set('doc_type', type); f.set('file', new Blob([buf]), name); return f; };
async function codeLogin(c, channel, target, purpose, extra = {}) {
  const s = await c.post('/api/auth/code', { channel, target, purpose, ...extra });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const v = await c.post('/api/auth/verify', { channel, target, purpose, code: s.data.dev_code });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  await c.get('/api/auth/session');
  return v.data.user;
}
async function mfa(c) {
  const s = await c.post('/api/auth/mfa/setup', {}); assert.equal(s.status, 200, JSON.stringify(s.data));
  const v = await c.post('/api/auth/mfa/verify', { code: totpAt(s.data.secret, Math.floor(Date.now() / 30000)) }); assert.equal(v.status, 200, JSON.stringify(v.data));
  return s.data.secret;
}

const ceo = client(), cust = client(), cust2 = client(), cash = client(), mgr = client(), anon = client();
let custLoan, secretCash;

test('public info, calculator and security headers', async () => {
  const r = await fetch(base + '/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  const i = await anon.get('/api/public/info'); assert.equal(i.data.company.help_phone, '+255612725935'); assert.ok(i.data.products.length >= 4);
});

test('CEO registers with the CEO e-mail: the one-time code is the whole sign-in', async () => {
  const u = await codeLogin(ceo, 'email', 'ceo@busanda.co.tz', 'staff_signup', { full_name: 'Amina Busanda', role_requested: 'manager', admin_request: true });
  assert.ok(u.is_ceo, 'first account with CEO_EMAIL becomes CEO'); assert.equal(u.status, 'active');
  assert.equal((await ceo.get('/api/auth/session')).data.user.mfa_ok, true, 'no extra step after the code');
  const d = await ceo.get('/api/office/dashboard'); assert.equal(d.status, 200); assert.equal(d.data.scope, 'company');
});

test('changes without the CSRF token, or from another website, are refused', async () => {
  const keep = ceo.csrf; ceo.setCsrf('wrong');
  assert.equal((await ceo.post('/api/office/borrowers', { full_name: 'X Y', phone: '0712000000' })).status, 403);
  ceo.setCsrf(keep);
  assert.equal((await ceo.post('/api/office/borrowers', { full_name: 'X Y', phone: '0712000000' }, { origin: 'https://evil.example' })).status, 403);
});

test('customer signs up by SMS code, registers, and gets an account automatically', async () => {
  const u = await codeLogin(cust, 'sms', '0754 000 111', 'customer');
  assert.equal(u.kind, 'customer'); assert.equal(u.phone, '+255754000111');
  let s = await cust.get('/api/customer/me'); assert.ok(s.data.missing.length > 5);
  const early = await cust.post('/api/customer/complete', {}); assert.equal(early.status, 400); assert.match(early.data.error, /Still missing|Fill in the registration form/);
  const bad = await cust.post('/api/customer/documents', file('id_front', Buffer.from('<script>alert(1)</script>'), 'x.png')); assert.equal(bad.status, 400, 'fake image refused by content check');
  await cust.post('/api/customer/documents', file('id_front')); await cust.post('/api/customer/documents', file('photo'));
  s = await cust.put('/api/customer/form', { consent: true, form: { full_name: 'Saida Juma Bakari', nida: '19920304000011000022', phone: '0754000111', dob: '1992-03-04', gender: 'Female', occupation: 'Mama lishe', region: 'Dar es Salaam', district: 'Temeke', ward: 'Mbagala', kin_name: 'Juma Bakari', kin_phone: '0715222333', guar_name: 'Rehema Ally', guar_phone: '0688444555' } });
  assert.deepEqual(s.data.missing, [], JSON.stringify(s.data.missing));
  const c = await cust.post('/api/customer/complete', {}); assert.equal(c.status, 200, JSON.stringify(c.data));
  assert.match(c.data.acct_no, /^KUW-\d{6}$/); assert.equal(c.data.account.acct_no, c.data.acct_no);
  const prod = (await anon.get('/api/public/info')).data.products[0];
  assert.equal((await cust.post('/api/customer/loans', { product_id: prod.id, amount: prod.max_amount + 1, purpose: 'x' })).status, 400, 'limits enforced');
  const a = await cust.post('/api/customer/loans', { product_id: prod.id, amount: 500000, purpose: 'Stock for my kiosk' }); assert.equal(a.status, 200);
  custLoan = a.data.loans[0]; assert.equal(custLoan.status, 'pending');
  assert.equal((await cust.post('/api/customer/loans', { product_id: prod.id, amount: 500000 })).status, 400, 'one pending application');
});

test('a customer cannot reach the back office or another customer\'s files', async () => {
  assert.equal((await cust.get('/api/office/borrowers')).status, 403);
  const u = await codeLogin(cust2, 'email', 'asha@gmail.com', 'customer');
  assert.equal(u.phone_verified, false);
  const s = await cust2.get('/api/customer/me'); assert.ok(s.data.missing.some((m) => /Verify your phone|valid Tanzanian/.test(m[1])));
  const doc = await db.prepare("SELECT id FROM documents WHERE owner_type = 'borrower' LIMIT 1").get();
  assert.equal((await cust2.get('/api/customer/documents/' + doc.id)).status, 404);
  const pc = await cust2.post('/api/customer/phone/code', { phone: '0754000111' }); assert.equal(pc.status, 400, 'phone already used by another account');
  const p2 = await cust2.post('/api/customer/phone/code', { phone: '0713000444' }); assert.equal(p2.status, 200);
  const pv = await cust2.post('/api/customer/phone/verify', { phone: '0713000444', code: p2.data.dev_code }); assert.equal(pv.status, 200); assert.equal(pv.data.phone_verified, true);
  await cust2.put('/api/customer/form', { form: { nida: '19920304000011000022' } });
  assert.ok((await cust2.get('/api/customer/me')).data.missing.some((m) => /already has an account/.test(m[1])), 'same NIDA cannot open a second account');
});

test('wrong codes are limited to five tries', async () => {
  const c = client();
  await c.post('/api/auth/code', { channel: 'sms', target: '0754999888', purpose: 'customer' });
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/verify', { channel: 'sms', target: '0754999888', purpose: 'customer', code: '000000' })).status, 400);
  assert.equal((await c.post('/api/auth/verify', { channel: 'sms', target: '0754999888', purpose: 'customer', code: '123456' })).status, 429);
});

test('staff sign up stays pending until onboarding is complete and the CEO approves', async () => {
  const u = await codeLogin(cash, 'sms', '0716000777', 'staff_signup', { full_name: 'Neema Juma', role_requested: 'cashier', password: 'Mikopo2026safe' });
  assert.equal(u.status, 'pending');
  assert.equal((await cash.get('/api/office/dashboard')).status, 403);
  const staff = (await ceo.get('/api/office/staff')).data; const n = staff.find((x) => x.full_name === 'Neema Juma');
  const early = await ceo.post(`/api/office/staff/${n.id}/access`, { role: 'cashier', status: 'active' }); assert.equal(early.status, 400); assert.match(early.data.error, /Onboarding missing/);
  const e = await ceo.post('/api/office/employees', { full_name: 'Neema Juma', id_type: 'NIDA', id_number: '19950101000022000033', phone: '0716000777', position: 'Cashier' }); assert.equal(e.status, 200, JSON.stringify(e.data));
  assert.equal((await ceo.post(`/api/office/employees/${e.data.id}/documents`, file('fingerprint'))).status, 400, 'no fingerprints without consent');
  const checks = Object.fromEntries(['idVerified', 'policeCleared', 'refsChecked', 'contractSigned', 'conductSigned', 'fingerprint'].map((k) => [k, true]));
  const upd = await ceo.put(`/api/office/employees/${e.data.id}`, { full_name: 'Neema Juma', id_type: 'NIDA', id_number: '19950101000022000033', consent: true, checks, user_id: n.id, status: 'onboarding' }); assert.equal(upd.status, 200, JSON.stringify(upd.data));
  for (const t of ['photo', 'idcopy', 'contract', 'fingerprint']) { const up = await ceo.post(`/api/office/employees/${e.data.id}/documents`, file(t)); assert.equal(up.status, 200, t + ' ' + JSON.stringify(up.data)); }
  const mine = await cash.get('/api/auth/my-onboarding'); assert.equal(mine.data.complete, true);
  const ok = await ceo.post(`/api/office/staff/${n.id}/access`, { role: 'cashier', status: 'active', extra_perms: [] }); assert.equal(ok.status, 200, JSON.stringify(ok.data));
  // a password alone is not enough: a one-time code to the person's own phone follows
  const c3 = client(); assert.equal((await c3.post('/api/auth/password', { identifier: '0716000777', password: 'Mikopo2026safe' })).status, 200);
  const s3 = await c3.get('/api/auth/session'); assert.equal(s3.data.user.mfa_ok, false); assert.equal(s3.data.user.code_to[0].channel, 'sms');
  assert.equal((await c3.get('/api/office/dashboard')).status, 401, 'no back office after a password only');
  const sent = await c3.post('/api/auth/step/send', {}); assert.equal(sent.status, 200, JSON.stringify(sent.data)); assert.match(sent.data.masked, /•••/);
  assert.equal((await c3.post('/api/auth/step/verify', { code: '000000' === sent.data.dev_code ? '111111' : '000000' })).status, 400, 'wrong code refused');
  assert.equal((await c3.post('/api/auth/step/verify', { code: sent.data.dev_code })).status, 200);
  assert.equal((await c3.get('/api/office/dashboard')).status, 200, 'back office opens after the code');
  // cashier signs in with the password, then the (optional) authenticator app
  const c2 = client(); const lg = await c2.post('/api/auth/password', { identifier: '0716000777', password: 'Mikopo2026safe' }); assert.equal(lg.status, 200);
  await c2.get('/api/auth/session'); secretCash = await mfa(c2);
  assert.equal((await c2.get('/api/office/borrowers')).data.length, 0, 'a cashier sees no borrower list');
  assert.equal((await c2.get('/api/office/staff')).status, 403);
  assert.equal((await c2.post('/api/office/borrowers', { full_name: 'X Y', phone: '0712000001' })).status, 403);
});

test('the CEO can give one staff member several roles; permissions add up', async () => {
  const list = (await ceo.get('/api/office/staff')).data; const n = list.find((u) => u.phone === '+255716000777');
  assert.equal((await ceo.post(`/api/office/staff/${n.id}/access`, { roles: ['nonsense'], status: 'active' })).status, 400, 'at least one real role');
  const r = await ceo.post(`/api/office/staff/${n.id}/access`, { roles: ['cashier', 'marketing', 'cashier', 'bogus'], status: 'active', extra_perms: [] }); assert.equal(r.status, 200, JSON.stringify(r.data));
  const m = (await ceo.get('/api/office/staff')).data.find((u) => u.id === n.id);
  assert.deepEqual(m.roles, ['cashier', 'marketing']); assert.equal(m.role, 'cashier', 'first role is the main one');
  for (const p of ['payments.record', 'expenses.record', 'borrowers.create', 'crm.use']) assert.ok(m.perms.includes(p), p + ' ' + JSON.stringify(m));
  assert.ok(!m.perms.includes('loans.approve'));
  // back to a single role for the rest of the tests
  assert.equal((await ceo.post(`/api/office/staff/${n.id}/access`, { role: 'cashier', status: 'active', extra_perms: [] })).status, 200);
  assert.deepEqual((await ceo.get('/api/office/staff')).data.find((u) => u.id === n.id).roles, ['cashier']);
});

test('wrong passwords lock the account for a while', async () => {
  const c = client();
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/password', { identifier: '0716000777', password: 'nope' })).status, 400);
  assert.equal((await c.post('/api/auth/password', { identifier: '0716000777', password: 'Mikopo2026safe' })).status, 429);
  await db.prepare("UPDATE users SET failed_logins = 0, locked_until = 0 WHERE phone = '+255716000777'").run();
});

test('loan: verify documents, approve, pay out, repay; reversal needs a second person', async () => {
  const b = custLoan.borrower_id || (await db.prepare('SELECT borrower_id FROM loans WHERE id = ?').get(custLoan.id)).borrower_id;
  assert.equal((await ceo.post(`/api/office/loans/${custLoan.id}/decide`, { approve: true })).data.error.includes('Verify'), true, 'approval needs verified documents');
  assert.equal((await ceo.post(`/api/office/borrowers/${b}/kyc`, {})).status, 200);
  assert.equal((await ceo.post(`/api/office/loans/${custLoan.id}/decide`, { approve: true })).status, 200);
  assert.equal((await ceo.post(`/api/office/loans/${custLoan.id}/disburse`, { channel: 'mobile' })).status, 200);
  const L1 = (await ceo.get(`/api/office/loans/${custLoan.id}`)).data;
  assert.equal(L1.loan.status, 'active'); assert.equal(L1.schedule.length, 12); assert.equal(L1.loan.balance, 638462);
  const cash2 = client(); await cash2.post('/api/auth/password', { identifier: '0716000777', password: 'Mikopo2026safe' }); await cash2.get('/api/auth/session');
  await cash2.post('/api/auth/mfa/verify', { code: totpAt(secretCash, Math.floor(Date.now() / 30000)) });
  const look = await cash2.get('/api/office/lookup?q=KUW-000001'); assert.equal(look.data[0].loans[0].id, custLoan.id); assert.match(look.data[0].phone, /^•••/);
  assert.equal((await cash2.post('/api/office/payments', { loan_id: custLoan.id, amount: 60000, channel: 'mobile' })).status, 400, 'mobile money needs a reference');
  const p = await cash2.post('/api/office/payments', { loan_id: custLoan.id, amount: 60000, channel: 'mobile', ref: 'QK7H2LM1' }); assert.equal(p.status, 200); assert.equal(p.data.balance, 578462);
  assert.equal((await cash2.post('/api/office/payments', { loan_id: custLoan.id, amount: 60000, channel: 'mobile', ref: 'QK7H2LM1' })).status, 400, 'same reference twice refused');
  const cv = (await cust.get('/api/customer/me')).data; assert.equal(cv.loans[0].balance, 578462); assert.equal(cv.payments.length, 1);
  const pid = (await db.prepare('SELECT id FROM payments LIMIT 1').get()).id;
  assert.equal((await cash2.post(`/api/office/payments/${pid}/reverse-request`, { reason: 'Wrong loan' })).status, 200);
  assert.equal((await cash2.post(`/api/office/payments/${pid}/reverse-decide`, { approve: true })).status, 403, 'cashier cannot approve reversals');
  assert.equal((await ceo.post(`/api/office/payments/${pid}/reverse-decide`, { approve: true })).status, 200);
  assert.equal((await ceo.get(`/api/office/loans/${custLoan.id}`)).data.loan.balance, 638462);
});

test('records cannot be tampered with, and the audit chain checks out', async () => {
  await assert.rejects(() => db.prepare('DELETE FROM payments').run(), /cannot be deleted/);
  await assert.rejects(() => db.prepare('UPDATE payments SET amount = 1').run(), /cannot be changed/);
  await assert.rejects(() => db.prepare('DELETE FROM audit').run(), /cannot be deleted/);
  await assert.rejects(() => db.prepare("UPDATE audit SET detail = 'x'").run(), /cannot be changed/);
  const a = await ceo.get('/api/office/audit'); assert.equal(a.data.check.ok, true); assert.ok(a.data.check.checked > 10);
  assert.ok([401, 403].includes((await cash.get('/api/office/audit')).status), 'cashier cannot read the audit log');
});

test('admin creates a staff account; the person signs in with a code and waits', async () => {
  const inv = await ceo.post('/api/office/staff/invite', { full_name: 'Baraka Said', email: 'baraka@gmail.com', role: 'loan_officer' }); assert.equal(inv.status, 200);
  const c = client(); const u = await codeLogin(c, 'email', 'baraka@gmail.com', 'staff_login');
  assert.equal(u.status, 'pending'); assert.equal((await c.get('/api/office/loans')).status, 403);
  const none = await client().post('/api/auth/code', { channel: 'email', target: 'nobody@x.co', purpose: 'staff_login' }); assert.equal(none.status, 200); assert.equal(none.data.dev_code, undefined, 'same answer, no code, for unknown accounts');
});

test('sign out, and sign out on all devices', async () => {
  const a = client(), b = client();
  for (const c of [a, b]) { assert.equal((await c.post('/api/auth/password', { identifier: '0716000777', password: 'Mikopo2026safe' })).status, 200); await c.get('/api/auth/session'); await c.post('/api/auth/mfa/verify', { code: totpAt(secretCash, Math.floor(Date.now() / 30000)) }); }
  assert.equal((await b.get('/api/office/payments')).status, 200);
  await a.post('/api/auth/logout', {});
  assert.equal((await a.get('/api/office/payments')).status, 401, 'signed out on this device');
  assert.equal((await b.get('/api/office/payments')).status, 200, 'other device still signed in');
  const c = client(); await c.post('/api/auth/password', { identifier: '0716000777', password: 'Mikopo2026safe' }); await c.get('/api/auth/session');
  await c.post('/api/auth/logout-all', {});
  assert.equal((await b.get('/api/office/payments')).status, 401, 'sign out on all devices closes the other sessions');
});
