// Tests for top-ups, CRM, GPS visits, expenses, profit & loss, payroll and leave. Run with `npm test`.
const os = require('os'), fs = require('fs'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-mod-'));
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
const { hashPassword } = require('../src/auth');
const { addPeriods } = require('../src/loans');
const { paye } = require('../src/payroll');
const { today } = require('../src/util');

const ceo = client(), officer = client(), cashier = client(), acct = client();
const ids = {};
async function staff(c, phone, name, role) {
  await db.prepare("INSERT INTO users (kind, phone, phone_verified, full_name, status, role, password_hash, created_at) VALUES ('staff', ?, 1, ?, 'active', ?, ?, ?)").run('+255' + phone.slice(1), name, role, hashPassword('Mikopo2026safe'), Date.now());
  assert.equal((await c.post('/api/auth/password', { identifier: phone, password: 'Mikopo2026safe' })).status, 200);
  await c.get('/api/auth/session'); await mfa(c);
  return (await db.prepare('SELECT id FROM users WHERE phone = ?').get('+255' + phone.slice(1))).id;
}

test('set up: CEO, a loan officer, a cashier and an accountant', async () => {
  await codeLogin(ceo, 'email', 'ceo@busanda.co.tz', 'staff_signup', { full_name: 'Amina Busanda', role_requested: 'manager' }); await mfa(ceo);
  ids.officer = await staff(officer, '0716100001', 'Juma Ally', 'loan_officer');
  ids.cashier = await staff(cashier, '0716100002', 'Neema Juma', 'cashier');
  ids.acct = await staff(acct, '0716100003', 'Rehema Said', 'accountant');
});

test('PAYE follows the monthly bands', () => {
  const bands = [[270000, 0], [520000, 8], [760000, 20], [1000000, 25], [null, 30]];
  assert.equal(paye(270000, bands), 0); assert.equal(paye(520000, bands), 20000); assert.equal(paye(760000, bands), 68000); assert.equal(paye(1000000, bands), 128000); assert.equal(paye(1500000, bands), 278000);
});

test('top-up: clears the old loan, waives future interest, pays out the difference', async () => {
  const b = await ceo.post('/api/office/borrowers', { full_name: 'Halima Mussa', phone: '0754300300', nida: '19850101000011000011' }); assert.equal(b.status, 200, JSON.stringify(b.data));
  ids.borrower = b.data.id;
  assert.equal((await ceo.post(`/api/office/borrowers/${ids.borrower}/kyc`, { seen_original: true })).status, 200);
  const prod = (await db.prepare("SELECT id FROM products WHERE name LIKE 'Mkopo Binafsi%'").get()).id; ids.prod = prod; // 8% flat, monthly x6, fee 2%
  const ln = await ceo.post('/api/office/loans', { borrower_id: ids.borrower, product_id: prod, amount: 600000 }); assert.equal(ln.status, 200, JSON.stringify(ln.data));
  assert.equal((await ceo.post(`/api/office/loans/${ln.data.id}/decide`, { approve: true })).status, 200);
  let start = addPeriods(today(), 'monthly', -2); // two instalments already due
  assert.equal((await ceo.post(`/api/office/loans/${ln.data.id}/disburse`, { channel: 'mobile', start })).status, 200);
  ids.old = ln.data.id;
  assert.equal((await ceo.get(`/api/office/loans/${ids.old}`)).data.loan.balance, 888000);
  // too early: under 30% repaid (only the CEO may override)
  assert.equal((await officer.get(`/api/office/loans/${ids.old}/topup-quote`)).status, 404, 'officer cannot see a borrower that is not theirs');
  assert.equal((await ceo.post('/api/office/payments', { loan_id: ids.old, amount: 296000, channel: 'cash' })).status, 200);
  const q = await ceo.get(`/api/office/loans/${ids.old}/topup-quote?amount=1000000&product_id=${prod}`); assert.equal(q.status, 200, JSON.stringify(q.data));
  assert.equal(q.data.payoff.amount, 400000); assert.equal(q.data.payoff.waived, 192000); assert.equal(q.data.cash_to_borrower, 580000);
  assert.equal((await ceo.post(`/api/office/loans/${ids.old}/topup`, { amount: 300000, product_id: prod })).status, 400, 'new amount must cover the old balance');
  const t = await ceo.post(`/api/office/loans/${ids.old}/topup`, { amount: 1000000, product_id: prod }); assert.equal(t.status, 200, JSON.stringify(t.data));
  assert.equal((await ceo.post(`/api/office/loans/${ids.old}/topup`, { amount: 1000000, product_id: prod })).status, 400, 'only one application at a time');
  assert.equal((await ceo.post(`/api/office/loans/${t.data.id}/decide`, { approve: true })).status, 200);
  const d = await ceo.post(`/api/office/loans/${t.data.id}/disburse`, { channel: 'mobile' }); assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.equal(d.data.settled, 400000); assert.equal(d.data.cash_to_borrower, 580000);
  const old = (await ceo.get(`/api/office/loans/${ids.old}`)).data.loan; assert.equal(old.status, 'paid'); assert.equal(old.balance, 0); assert.equal(old.arrears, 0);
  const nw = (await ceo.get(`/api/office/loans/${t.data.id}`)).data.loan; assert.equal(nw.status, 'active'); assert.equal(nw.topup_of_no, old.loan_no);
  ids.newLoan = t.data.id;
  await assert.rejects(() => db.prepare('DELETE FROM settlements').run(), /cannot be deleted/);
});

test('CRM: prospects, contacts and promises to pay, visible only to the right people', async () => {
  const l = await officer.post('/api/office/crm/leads', { full_name: 'Baraka Mwita', phone: '0765400400', business: 'Duka la nafaka', next_date: today() }); assert.equal(l.status, 200, JSON.stringify(l.data));
  assert.equal((await officer.post('/api/office/crm/leads', { full_name: 'Baraka M', phone: '0765400400' })).status, 400, 'no duplicate open prospects');
  assert.equal((await cashier.get('/api/office/crm/leads')).status, 403, 'cashiers have no CRM');
  assert.equal((await officer.post('/api/office/crm/interactions', { lead_id: l.data.id, kind: 'call', note: 'Interested in 500k' })).status, 200);
  assert.equal((await officer.get(`/api/office/crm/leads/${l.data.id}`)).data.lead.stage, 'contacted');
  // a debt collector-style action on a borrower with a running loan
  assert.equal((await officer.post('/api/office/crm/interactions', { borrower_id: ids.borrower, kind: 'promise', promise_date: today(), promise_amount: 150000 })).status, 200);
  const td = (await officer.get('/api/office/crm/today')).data; assert.equal(td.promises.length, 1); assert.equal(td.leads.length, 1);
  assert.equal((await ceo.get('/api/office/crm/leads')).data.rows.length, 1, 'the CEO sees every prospect');
  const pid = td.promises[0].id;
  assert.equal((await officer.post(`/api/office/crm/interactions/${pid}/promise`, { status: 'kept' })).status, 200);
  assert.equal((await officer.post(`/api/office/crm/leads/${l.data.id}/convert`, { borrower_id: ids.borrower })).status, 404, 'cannot link to a borrower that is not theirs');
});

test('GPS visits are stamped by the server and cannot be changed', async () => {
  assert.equal((await officer.post('/api/office/visits', { borrower_id: ids.borrower, purpose: 'Collection' })).status, 400, 'no GPS, no visit');
  const v = await officer.post('/api/office/visits', { borrower_id: ids.borrower, purpose: 'Collection', lat: -6.8161, lng: 39.2803, accuracy: 12, note: 'Paid part' }); assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.equal((await officer.post('/api/office/visits', { borrower_id: ids.borrower, purpose: 'Home verification', lat: -6.8161, lng: 39.2803, set_home: true })).status, 404, 'only their own borrowers\' home');
  assert.equal((await ceo.post('/api/office/visits', { borrower_id: ids.borrower, purpose: 'Home verification', lat: -6.8170, lng: 39.2810, accuracy: 8, set_home: true })).status, 200);
  const mine = (await officer.get('/api/office/visits')).data.rows; assert.equal(mine.length, 1); assert.ok(mine[0].from_home_m > 50 && mine[0].from_home_m < 200);
  assert.equal((await ceo.get('/api/office/visits')).data.rows.length, 2);
  await assert.rejects(() => db.prepare('UPDATE visits SET lat = 0').run(), /cannot be changed/);
  const pay = await ceo.post('/api/office/payments', { loan_id: ids.newLoan, amount: 50000, channel: 'cash', lat: -6.81, lng: 39.28 }); assert.equal(pay.status, 200);
  assert.ok((await db.prepare('SELECT lat FROM payments ORDER BY id DESC LIMIT 1').get()).lat < -6);
});

test('expenses: recorded with a reference, voided only by a second person', async () => {
  assert.equal((await officer.post('/api/office/expenses', { category: 'Rent', amount: 300000, channel: 'cash', description: 'x' })).status, 403);
  assert.equal((await acct.post('/api/office/expenses', { category: 'Rent', amount: 300000, channel: 'bank', description: 'Office rent' })).status, 400, 'bank needs a reference');
  assert.equal((await acct.post('/api/office/expenses', { category: 'Salaries & wages', amount: 1, channel: 'cash', description: 'x' })).status, 400, 'salaries come from payroll');
  assert.equal((await acct.post('/api/office/expenses', { category: 'Rent', amount: 300000, channel: 'bank', ref: 'CRDB-889', description: 'Office rent' })).status, 200);
  const e2 = await cashier.post('/api/office/expenses', { category: 'Transport & fuel', amount: 50000, channel: 'cash', description: 'Boda boda to Kariakoo' }); assert.equal(e2.status, 200);
  assert.equal((await cashier.get('/api/office/expenses')).data.rows.length, 1, 'a cashier sees only their own expenses');
  const id = (await db.prepare("SELECT id FROM expenses WHERE exp_no = ?").get(e2.data.exp_no)).id;
  assert.equal((await cashier.post(`/api/office/expenses/${id}/void`, { reason: 'dup' })).status, 403);
  assert.equal((await acct.post(`/api/office/expenses/${id}/void`, { reason: 'Duplicate' })).status, 200);
  await assert.rejects(() => db.prepare('UPDATE expenses SET amount = 1').run(), /cannot be changed/);
});

test('payroll: accountant prepares, only the CEO approves, staff see only their own payslip', async () => {
  const e = await ceo.post('/api/office/employees', { full_name: 'Juma Ally', id_type: 'NIDA', id_number: '19900101000033000044', phone: '0716100001', position: 'Loan officer' }); assert.equal(e.status, 200);
  assert.equal((await ceo.put(`/api/office/employees/${e.data.id}`, { full_name: 'Juma Ally', id_type: 'NIDA', id_number: '19900101000033000044', user_id: ids.officer, status: 'active', consent: true })).status, 200);
  assert.equal((await officer.get('/api/office/payroll/employees')).status, 403, 'salaries are private');
  assert.equal((await acct.put(`/api/office/payroll/employees/${e.data.id}`, { basic_salary: 800000, allowances: 100000, pay_channel: 'bank', bank_name: 'NMB', bank_account: '2041000111' })).status, 200);
  const m = today().slice(0, 7);
  const run = await acct.post('/api/office/payroll/runs', { month: m }); assert.equal(run.status, 200, JSON.stringify(run.data));
  const r = (await acct.get(`/api/office/payroll/runs/${run.data.id}`)).data; const s = r.slips[0];
  assert.deepEqual([s.gross, s.nssf_ee, s.paye, s.net, s.nssf_er, s.wcf], [900000, 90000, 80500, 729500, 90000, 4500]);
  assert.equal(r.run.totals.employer_cost, 994500);
  assert.equal((await acct.post(`/api/office/payroll/runs/${run.data.id}/approve`, {})).status, 403, 'only the CEO approves');
  assert.equal((await acct.post(`/api/office/payroll/runs/${run.data.id}/paid`, {})).status, 400, 'not before approval');
  assert.equal((await ceo.post(`/api/office/payroll/runs/${run.data.id}/approve`, {})).status, 200);
  assert.equal((await acct.put(`/api/office/payroll/runs/${run.data.id}/slips/${s.id}`, { advance: 10000 })).status, 400, 'approved payroll is locked');
  await assert.rejects(() => db.prepare('UPDATE payslips SET net = 1').run(), /cannot be changed/);
  assert.equal((await acct.post(`/api/office/payroll/runs/${run.data.id}/paid`, { paid_on: today() })).status, 200);
  const my = (await officer.get('/api/office/my/payslips')).data; assert.equal(my.length, 1); assert.equal(my[0].net, 729500);
  assert.equal((await cashier.get('/api/office/my/payslips')).data.length, 0);
});

test('profit & loss: interest, fees and expenses for the period', async () => {
  assert.equal((await officer.get('/api/office/finance/pnl')).status, 403);
  const p = (await acct.get(`/api/office/finance/pnl?from=${today().slice(0, 8)}01&to=${today()}`)).data;
  assert.equal(p.income.fees, 32000); // 2% of 600k + 2% of 1m
  assert.equal(p.income.interest, 96000 + 50000); // two flat instalments of 48k; the 50k paid on the top-up goes to its first instalment's interest (80k) first; the settlement is principal only
  assert.equal(p.expenses.total, 300000 + 994500);
  assert.equal(p.net, p.income.total - p.expenses.total);
  assert.equal(p.cash.disbursed, (600000 - 12000) + (1000000 - 20000 - 400000));
});

test('leave: staff ask for their own, someone else decides', async () => {
  assert.equal((await officer.post('/api/office/my/leave', { kind: 'Annual', start_date: '2027-03-01', end_date: '2027-04-10' })).status, 400, 'more than 28 days');
  assert.equal((await officer.post('/api/office/my/leave', { kind: 'Annual', start_date: '2027-03-01', end_date: '2027-03-06' })).status, 200);
  assert.equal((await officer.post('/api/office/my/leave', { kind: 'Sick', start_date: '2027-03-03', end_date: '2027-03-03' })).status, 400, 'overlap');
  assert.equal((await cashier.post('/api/office/my/leave', { kind: 'Annual', start_date: '2027-03-01', end_date: '2027-03-02' })).status, 400, 'no employee record');
  const L = (await ceo.get('/api/office/leave')).data; assert.equal(L[0].days, 6);
  assert.equal((await officer.post(`/api/office/leave/${L[0].id}/decide`, { approve: true })).status, 403);
  assert.equal((await ceo.post(`/api/office/leave/${L[0].id}/decide`, { approve: true })).status, 200);
  assert.equal((await officer.get('/api/office/my/leave?year=2027')).data.used, 6);
});

test('the audit chain still checks out after all of this', async () => {
  const a = (await ceo.get('/api/office/audit')).data; assert.equal(a.check.ok, true); assert.ok(a.rows.some((x) => x.action === 'Closed loan by top-up'));
});
