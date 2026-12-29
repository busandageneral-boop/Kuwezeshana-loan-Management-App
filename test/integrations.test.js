// Integrations: API keys, REST API (/api/v1), MCP server (/mcp) and signed webhooks.
const os = require('os'), fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-int-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_SHOW_CODES: '1', CEO_EMAIL: 'ceo@busanda.co.tz', SECRET_KEY: 'x'.repeat(40), AUTH_RATE_LIMIT: '100000', API_RATE_LIMIT: '100000', NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db');
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const { db, now } = require('../src/db');
const L = require('../src/loans');
const I = require('../src/integrations');

let base, server, hook, hookUrl;
const received = [];
test.before(async () => {
  await require('../src/db').ready;
  await new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); });
  await new Promise((ok) => { hook = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { received.push({ headers: req.headers, body: b }); res.end('ok'); }); }).listen(0, () => { hookUrl = `http://127.0.0.1:${hook.address().port}/kw`; ok(); }); });
});
test.after(() => { server.close(); hook.close(); });

function client() {
  const jar = new Map(); let csrf = '';
  const call = async (method, url, body, headers = {}) => {
    const h = { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers };
    if (csrf) h['X-KW-CSRF'] = csrf;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
    if (data?.csrf) csrf = data.csrf;
    return { status: r.status, data, headers: r.headers };
  };
  return { get: (u, h) => call('GET', u, undefined, h), post: (u, b, h) => call('POST', u, b ?? {}, h), del: (u) => call('DELETE', u) };
}
const ceo = client(), ext = client();
const bearer = (k) => ({ Authorization: `Bearer ${k}` });
let fullKey, readKey, loanNo;

test('CEO creates API keys; the secret is shown once and stored only as a fingerprint', async () => {
  const s = await ceo.post('/api/auth/code', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login' });
  assert.equal((await ceo.post('/api/auth/verify', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login', code: s.data.dev_code })).status, 200);
  assert.equal((await ceo.post('/api/office/integrations/keys', { name: 'x', scopes: [] })).status, 400, 'needs a permission');
  const k = await ceo.post('/api/office/integrations/keys', { name: 'M-Pesa connector', scopes: ['products:read', 'borrowers:read', 'loans:read', 'payments:read', 'payments:write', 'reports:read', 'leads:write', 'bogus'], days: 365 });
  assert.equal(k.status, 200, JSON.stringify(k.data)); fullKey = k.data.key;
  assert.match(fullKey, /^kw_live_/); assert.ok(!k.data.scopes.includes('bogus'));
  readKey = (await ceo.post('/api/office/integrations/keys', { name: 'Read only', scopes: ['loans:read'] })).data.key;
  const row = await db.prepare('SELECT * FROM api_keys WHERE name = ?').get('M-Pesa connector');
  assert.notEqual(row.key_hash, fullKey); assert.ok(!JSON.stringify(row).includes(fullKey), 'the key itself is never stored');
  const list = (await ceo.get('/api/office/integrations')).data;
  assert.equal(list.keys.length, 2); assert.ok(!JSON.stringify(list).includes(fullKey));
  assert.match(list.mcp, /\/mcp$/);
});

test('REST API: keys are required and each key can do only what it allows', async () => {
  assert.equal((await ext.get('/api/v1/openapi.json')).data.openapi, '3.1.0');
  assert.equal((await ext.get('/api/v1/loans')).status, 401);
  assert.equal((await ext.get('/api/v1/loans', bearer('kw_live_nottherightkey'))).status, 401);
  const me = await ext.get('/api/v1/me', bearer(fullKey)); assert.equal(me.data.key, 'M-Pesa connector');
  assert.ok((await ext.get('/api/v1/products', bearer(fullKey))).data.data.length >= 1);
  assert.equal((await ext.get('/api/v1/products', bearer(readKey))).status, 403, 'read-only key has no products:read');
  assert.equal((await ext.get('/api/v1/borrowers', { ...bearer(fullKey), Origin: 'https://evil.example' })).status, 403, 'other websites cannot call it from a browser');

  // an active loan to work with
  const t = now();
  const bid = (await db.prepare("INSERT INTO borrowers (acct_no, full_name, phone, status, created_at) VALUES ('KUW-000900', 'Asha Mohamedi', '+255713900900', 'active', ?)").run(t)).lastInsertRowid;
  const p = await db.prepare('SELECT * FROM products ORDER BY id LIMIT 1').get();
  const lid = (await db.prepare("INSERT INTO loans (loan_no, borrower_id, product_id, product_name, principal, rate_pct, interest_type, frequency, installments, fee_pct, status, applied_at, disbursed_at) VALUES ('LN-000900', ?, ?, ?, 300000, ?, ?, ?, ?, ?, 'active', ?, ?)")
    .run(bid, p.id, p.name, p.rate_pct, p.interest_type, p.frequency, p.installments, p.fee_pct, t, t)).lastInsertRowid;
  const loan = await db.prepare('SELECT * FROM loans WHERE id = ?').get(lid);
  for (const x of L.buildSchedule(loan, require('../src/util').today())) await db.prepare('INSERT INTO installments (loan_id, n, due_date, principal, interest, total) VALUES (?,?,?,?,?,?)').run(lid, x.n, x.due_date, x.principal, x.interest, x.total);
  await L.recompute(lid); loanNo = 'LN-000900';

  const b = await ext.get('/api/v1/borrowers?q=asha', bearer(fullKey)); assert.equal(b.data.data[0].account_no, 'KUW-000900');
  const one = await ext.get('/api/v1/borrowers/KUW-000900', bearer(fullKey)); assert.equal(one.data.loans[0].loan_no, loanNo);
  const l = await ext.get(`/api/v1/loans/${loanNo}`, bearer(readKey)); assert.equal(l.status, 200); assert.ok(l.data.schedule.length > 0); assert.ok(l.data.balance > 0);
  assert.equal((await ext.get('/api/v1/loans/LN-999999', bearer(fullKey))).status, 404);
  const sum = await ext.get('/api/v1/reports/summary', bearer(fullKey)); assert.equal(sum.data.active_loans, 1);
});

test('webhooks: only public https addresses; deliveries are signed', async () => {
  for (const u of ['http://example.com/x', 'https://localhost/x', 'https://10.0.0.5/x', 'https://169.254.169.254/latest', 'not a url']) {
    assert.equal((await ceo.post('/api/office/integrations/webhooks', { url: u, events: ['payment.recorded'] })).status, 400, u);
  }
  const w = await ceo.post('/api/office/integrations/webhooks', { url: hookUrl, events: ['payment.recorded', 'lead.created'] });
  assert.equal(w.status, 200, JSON.stringify(w.data)); hook.secret = w.data.secret;
  const t = await ceo.post(`/api/office/integrations/webhooks/${w.data.id}/test`, {}); assert.equal(t.data.status, 200);
  assert.equal(JSON.parse(received.at(-1).body).event, 'ping');
});

test('REST API records a repayment; the same reference twice gives the same receipt', async () => {
  received.length = 0;
  assert.equal((await ext.post('/api/v1/payments', { loan_no: loanNo, amount: 25000, channel: 'mpesa', reference: 'QHX12ABC34' }, bearer(readKey))).status, 403);
  assert.equal((await ext.post('/api/v1/payments', { loan_no: loanNo, amount: 25000, channel: 'cash' }, bearer(fullKey))).status, 400, 'cash only in the office');
  const p1 = await ext.post('/api/v1/payments', { loan_no: loanNo, amount: 25000, channel: 'mpesa', reference: 'QHX12ABC34' }, bearer(fullKey));
  assert.equal(p1.status, 201, JSON.stringify(p1.data)); assert.match(p1.data.receipt_no, /^RC-/);
  const p2 = await ext.post('/api/v1/payments', { loan_no: loanNo, amount: 25000, channel: 'mpesa', reference: 'QHX12ABC34' }, bearer(fullKey));
  assert.equal(p2.status, 200); assert.equal(p2.data.duplicate, true); assert.equal(p2.data.receipt_no, p1.data.receipt_no);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM payments WHERE ref = 'QHX12ABC34'").get()).n, 1);
  const pays = await ext.get(`/api/v1/payments?loan_no=${loanNo}`, bearer(fullKey)); assert.equal(pays.data.data.length, 1);
  const audit = await db.prepare("SELECT detail FROM audit WHERE action = 'Recorded payment' ORDER BY id DESC LIMIT 1").get();
  assert.match(audit.detail, /via API key M-Pesa connector/);

  await I.settle();
  const msg = received.find((m) => m.headers['x-kuwezeshana-event'] === 'payment.recorded');
  assert.ok(msg, 'webhook delivered');
  const expect = 'sha256=' + crypto.createHmac('sha256', hook.secret).update(`${msg.headers['x-kuwezeshana-timestamp']}.${msg.body}`).digest('hex');
  assert.equal(msg.headers['x-kuwezeshana-signature'], expect, 'signature checks out');
  const body = JSON.parse(msg.body); assert.equal(body.data.receipt_no, p1.data.receipt_no); assert.equal(body.data.amount, 25000);
});

test('REST API adds prospects to the CRM', async () => {
  const a = await ext.post('/api/v1/leads', { full_name: 'Juma Hassani', phone: '0754000111', business: 'Duka', source: 'Website' }, bearer(fullKey));
  assert.equal(a.status, 201, JSON.stringify(a.data));
  const b = await ext.post('/api/v1/leads', { full_name: 'Juma Hassani', phone: '0754000111' }, bearer(fullKey)); assert.equal(b.data.duplicate, true);
  assert.equal((await ext.post('/api/v1/leads', { full_name: 'X' }, bearer(fullKey))).status, 400);
});

test('MCP server: AI assistants list and use only the tools their key allows', async () => {
  const rpc = (k, body) => ext.post('/mcp', body, { ...bearer(k), Accept: 'application/json, text/event-stream' });
  assert.equal((await ext.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).status, 401);
  const init = await rpc(fullKey, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(init.data.result.protocolVersion, '2025-06-18'); assert.equal(init.data.result.serverInfo.name, 'kuwezeshana'); assert.ok(init.headers.get('mcp-session-id'));
  assert.equal((await rpc(fullKey, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const all = (await rpc(fullKey, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).data.result.tools.map((t) => t.name);
  assert.ok(all.includes('record_payment') && all.includes('get_loan'));
  const few = (await rpc(readKey, { jsonrpc: '2.0', id: 3, method: 'tools/list' })).data.result.tools.map((t) => t.name);
  assert.deepEqual(few.sort(), ['get_loan', 'list_loans']);
  const loan = await rpc(readKey, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_loan', arguments: { loan_no: loanNo } } });
  assert.equal(loan.data.result.isError, false); assert.equal(loan.data.result.structuredContent.loan_no, loanNo);
  const denied = await rpc(readKey, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'record_payment', arguments: { loan_no: loanNo, amount: 1000, channel: 'mpesa', reference: 'ZZ1' } } });
  assert.equal(denied.data.result.isError, true); assert.match(denied.data.result.content[0].text, /payments:write/);
  const paid = await rpc(fullKey, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'record_payment', arguments: { loan_no: loanNo, amount: 10000, channel: 'airtel', reference: 'AIR-778899' } } });
  assert.equal(paid.data.result.isError, false, JSON.stringify(paid.data)); assert.match(paid.data.result.structuredContent.receipt_no, /^RC-/);
  assert.equal((await rpc(fullKey, { jsonrpc: '2.0', id: 7, method: 'nope' })).data.error.code, -32601);
  assert.equal((await ext.get('/mcp', bearer(fullKey))).status, 405);
});

test('a revoked key stops working at once', async () => {
  const k = (await ceo.get('/api/office/integrations')).data.keys.find((x) => x.name === 'Read only');
  assert.equal((await ceo.del('/api/office/integrations/keys/' + k.id)).status, 200);
  assert.equal((await ext.get(`/api/v1/loans/${loanNo}`, bearer(readKey))).status, 401);
  assert.equal((await ext.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, bearer(readKey))).status, 401);
});
