// Website applications by e-mail, and Lipa Namba payments reported by customers and confirmed by a cashier.
const os = require('os'), fs = require('fs'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-lipa-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_SHOW_CODES: '1', CEO_EMAIL: 'ceo@busanda.co.tz', SECRET_KEY: 'x'.repeat(40), AUTH_RATE_LIMIT: '100000', APPLY_RATE_LIMIT: '100000', NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db');
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const { db, now } = require('../src/db');
const L = require('../src/loans');
let base, server;
test.before(async () => { await require('../src/db').ready; await new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); }); });
test.after(() => server.close());
function client() {
  const jar = new Map(); let csrf = '';
  const call = async (method, url, body) => {
    const h = { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (csrf) h['X-KW-CSRF'] = csrf;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
    if (data?.csrf) csrf = data.csrf;
    return { status: r.status, data };
  };
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b ?? {}), put: (u, b) => call('PUT', u, b) };
}
const signIn = async (c, channel, target, purpose) => { const s = await c.post('/api/auth/code', { channel, target, purpose }); const v = await c.post('/api/auth/verify', { channel, target, purpose, code: s.data.dev_code }); assert.equal(v.status, 200, JSON.stringify(v.data)); };
const ceo = client(), cust = client(), anon = client();
let pid;

test('website application with an e-mail address is saved for the loan officers', async () => {
  pid = (await anon.get('/api/public/info')).data.products[0].id;
  const base = { full_name: 'Rehema Juma', phone: '0715123456', email: 'rehema@example.com', location: 'Kariakoo', business: 'Mama lishe', product_id: pid, amount: '300000' };
  assert.equal((await anon.post('/api/public/apply', { ...base, email: '' })).status, 400, 'e-mail required');
  assert.equal((await anon.post('/api/public/apply', { ...base, phone: '123' })).status, 400, 'TZ phone required');
  assert.equal((await anon.post('/api/public/apply', { ...base, amount: '999999999' })).status, 400, 'within product limits');
  const r = await anon.post('/api/public/apply', base);
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.match(r.data.reference, /^WEB-\d+/);
  const lead = await db.prepare("SELECT * FROM leads WHERE phone = '+255715123456'").get();
  assert.equal(lead.email, 'rehema@example.com'); assert.equal(lead.source, 'Website application'); assert.equal(lead.amount_wanted, 300000);
  await anon.post('/api/public/apply', { ...base, amount: '400000' });
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM leads WHERE phone = '+255715123456'").get()).n, 1, 'same person: one prospect, updated');
  assert.equal((await db.prepare("SELECT amount_wanted FROM leads WHERE phone = '+255715123456'").get()).amount_wanted, 400000);
  await anon.post('/api/public/apply', { ...base, phone: '0715999888', website: 'spam.example' });
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM leads WHERE phone = '+255715999888'").get()).n, 0, 'robots filling the hidden field are ignored');
});

test('the CEO sets Lipa Namba numbers; the website shows them', async () => {
  await signIn(ceo, 'email', 'ceo@busanda.co.tz', 'staff_login');
  assert.equal((await ceo.put('/api/office/settings', { company: { lipa_mpesa: '12' } })).status, 400, 'too short');
  const r = await ceo.put('/api/office/settings', { company: { lipa_mpesa: '512 3456', lipa_airtel: '7788990', lipa_name: 'BUSANDA GENERAL CO LTD' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const lipa = (await anon.get('/api/public/info')).data.company.lipa;
  assert.deepEqual(lipa.map((x) => [x.provider, x.number]), [['M-Pesa', '5123456'], ['Airtel Money', '7788990']]);
  assert.equal(lipa[0].name, 'BUSANDA GENERAL CO LTD');
});

test('a customer reports a Lipa Namba payment; a cashier confirms it into a receipt', async () => {
  await signIn(cust, 'sms', '0716222333', 'customer');
  const uid = (await db.prepare("SELECT id FROM users WHERE phone = '+255716222333'").get()).id;
  const t = now();
  const bid = (await db.prepare("INSERT INTO borrowers (acct_no, full_name, phone, status, user_id, created_at) VALUES ('KUW-000777', 'Halima Said', '+255716222333', 'active', ?, ?)").run(uid, t)).lastInsertRowid;
  const p = await db.prepare('SELECT * FROM products WHERE id = ?').get(pid);
  const lid = (await db.prepare("INSERT INTO loans (loan_no, borrower_id, product_id, product_name, principal, rate_pct, interest_type, frequency, installments, fee_pct, status, applied_at, disbursed_at) VALUES ('LN-000777', ?, ?, ?, 200000, ?, ?, ?, ?, ?, 'active', ?, ?)")
    .run(bid, p.id, p.name, p.rate_pct, p.interest_type, p.frequency, p.installments, p.fee_pct, t, t)).lastInsertRowid;
  const loan = await db.prepare('SELECT * FROM loans WHERE id = ?').get(lid);
  for (const x of L.buildSchedule(loan, require('../src/util').today())) await db.prepare('INSERT INTO installments (loan_id, n, due_date, principal, interest, total) VALUES (?,?,?,?,?,?)').run(lid, x.n, x.due_date, x.principal, x.interest, x.total);
  const before = (await L.recompute(lid)).balance;

  const me = (await cust.get('/api/customer/me')).data; assert.equal(me.lipa.length, 2);
  assert.equal((await cust.post('/api/customer/payment-claims', { loan_id: lid, provider: 'mixx', amount: 20000, ref: 'QHX12ABC34' })).status, 400, 'network must be one we use');
  assert.equal((await cust.post('/api/customer/payment-claims', { loan_id: lid, provider: 'mpesa', amount: 20000, ref: 'x!' })).status, 400, 'transaction ID format');
  const c1 = await cust.post('/api/customer/payment-claims', { loan_id: lid, provider: 'mpesa', amount: 20000, ref: 'qhx12 abc34' });
  assert.equal(c1.status, 200, JSON.stringify(c1.data)); assert.equal(c1.data.claims[0].ref, 'QHX12ABC34'); assert.equal(c1.data.claims[0].status, 'pending');
  assert.equal((await cust.post('/api/customer/payment-claims', { loan_id: lid, provider: 'mpesa', amount: 20000, ref: 'QHX12ABC34' })).status, 400, 'same ID twice refused');
  assert.equal((await cust.get('/api/office/payment-claims')).status, 403, 'customers cannot see the cashier list');

  const list = (await ceo.get('/api/office/payment-claims')).data; assert.equal(list.length, 1); assert.equal(list[0].loan_no, 'LN-000777');
  const ok = await ceo.post('/api/office/payment-claims/' + list[0].id, { confirm: true, amount: 20000 });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.match(ok.data.receipt_no, /^RC-/); assert.equal(ok.data.balance, before - 20000);
  assert.equal((await ceo.post('/api/office/payment-claims/' + list[0].id, { confirm: true })).status, 400, 'cannot confirm twice');
  const pay = await db.prepare("SELECT * FROM payments WHERE ref = 'QHX12ABC34'").get(); assert.equal(pay.channel, 'mobile'); assert.equal(pay.amount, 20000);

  const c2 = await cust.post('/api/customer/payment-claims', { loan_id: lid, provider: 'airtel', amount: 5000, ref: 'AIR999FAKE' });
  assert.equal((await ceo.post('/api/office/payment-claims/' + c2.data.id, { confirm: false })).status, 400, 'a reason is needed');
  assert.equal((await ceo.post('/api/office/payment-claims/' + c2.data.id, { confirm: false, note: 'Not on the Airtel statement' })).status, 200);
  const mine = (await cust.get('/api/customer/me')).data.claims;
  assert.deepEqual(mine.map((x) => x.status), ['rejected', 'confirmed']); assert.equal(mine[0].note, 'Not on the Airtel statement'); assert.equal(mine[1].receipt_no, ok.data.receipt_no);
  assert.equal((await cust.post('/api/customer/payment-claims', { loan_id: lid, provider: 'mpesa', amount: 20000, ref: 'QHX12ABC34' })).status, 400, 'already recorded');
});

test('installable app: manifest, service worker, offline page and Android app links', async () => {
  const m = await fetch(base + '/manifest.webmanifest'); const man = await m.json();
  assert.equal(man.id, '/'); assert.equal(man.display, 'standalone'); assert.ok(man.icons.some((i) => i.purpose === 'maskable'));
  for (const s of [...man.icons, ...man.screenshots]) assert.equal((await fetch(base + s.src)).status, 200, s.src);
  const sw = await fetch(base + '/sw.js'); assert.equal(sw.status, 200); assert.equal(sw.headers.get('cache-control'), 'no-cache');
  assert.match(await sw.text(), /never cache account data/);
  assert.equal((await fetch(base + '/offline.html')).status, 200);
  assert.equal((await fetch(base + '/.well-known/assetlinks.json')).status, 404, 'not set up yet');
  process.env.ANDROID_SHA256 = 'not-a-fingerprint, ' + Array(32).fill('AB').join(':');
  const al = await (await fetch(base + '/.well-known/assetlinks.json')).json();
  assert.equal(al[0].target.package_name, 'tz.co.busanda.kuwezeshana'); assert.deepEqual(al[0].target.sha256_cert_fingerprints, [Array(32).fill('AB').join(':')]);
  delete process.env.ANDROID_SHA256;
});

test('share link: /app and /pakua open the download page, with a QR code to the same link', async () => {
  for (const u of ['/app', '/pakua']) { const r = await fetch(base + u); assert.equal(r.status, 200); assert.match(await r.text(), /app-page\.js/); }
  const q = await fetch(base + '/api/public/app-qr.svg'); assert.equal(q.status, 200); assert.match(q.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(await q.text(), /<svg/);
});
