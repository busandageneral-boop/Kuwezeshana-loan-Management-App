// Website & app visitor counts: anonymous recording and the report.
const os = require('os'), fs = require('fs'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-vis-'));
Object.assign(process.env, { DATA_DIR: dir, DEV_SHOW_CODES: '1', CEO_EMAIL: 'ceo@busanda.co.tz', SECRET_KEY: 'x'.repeat(40), AUTH_RATE_LIMIT: '100000', NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db');
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const { db } = require('../src/db');
let base, server;
test.before(async () => { await require('../src/db').ready; await new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); }); });
test.after(() => server.close());
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const send = async (ua, body) => (await (await fetch(base + '/api/public/track', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': ua }, body: JSON.stringify(body) })).json()).ok;
const A = 'visitorAAAAAAAAAAAA', B = 'visitorBBBBBBBBBBBB', C = 'visitorCCCCCCCCCCCC';

test('visits, installs and shares are recorded anonymously; robots and bad input are ignored', async () => {
  assert.equal(await send(ANDROID, { event: 'visit', vid: A, page: '/', ref: 'https://web.whatsapp.com/' }), true);
  assert.equal(await send(ANDROID, { event: 'visit', vid: A, page: 'akaunti' }), true);
  assert.equal(await send(IPHONE, { event: 'visit', vid: B, page: '/app', src: 'qr' }), true);
  assert.equal(await send(WIN, { event: 'visit', vid: C, page: '/', ref: 'https://www.google.com/' }), true);
  assert.equal(await send(WIN, { event: 'visit', vid: C, page: '/staff' }), true);
  assert.equal(await send(ANDROID, { event: 'install_click', vid: A }), true);
  assert.equal(await send(WIN, { event: 'install_click', vid: C }), true);
  assert.equal(await send(ANDROID, { event: 'installed', vid: A }), true);
  assert.equal(await send(IPHONE, { event: 'app_open', vid: B, standalone: true, src: 'app' }), true);
  assert.equal(await send(IPHONE, { event: 'app_open', vid: B, standalone: true, src: 'app' }), true);
  assert.equal(await send(ANDROID, { event: 'share', vid: A, channel: 'whatsapp' }), true);
  // ignored
  assert.equal(await send('Googlebot/2.1 (+http://www.google.com/bot.html)', { event: 'visit', vid: A, page: '/' }), false);
  assert.equal(await send('WhatsApp/2.23.20.0', { event: 'visit', vid: A, page: '/' }), false);
  assert.equal(await send(ANDROID, { event: 'hack', vid: A }), false);
  assert.equal(await send(ANDROID, { event: 'visit', vid: 'short' }), false);
  assert.equal(await send(ANDROID, { event: 'share', vid: A }), false);
  const rows = await db.prepare('SELECT * FROM site_events').all();
  assert.equal(rows.length, 11);
  assert.ok(!JSON.stringify(rows).includes(A), 'the visitor number itself is never stored');
});

test('the report counts visitors, installs (incl. iPhone app opens), sources, devices and shares', async () => {
  const anon = await fetch(base + '/api/office/reports/visitors'); assert.equal(anon.status, 401);
  const jar = new Map(); let csrf = '';
  const call = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(csrf ? { 'X-KW-CSRF': csrf } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } const d = await r.json(); if (d.csrf) csrf = d.csrf; return { status: r.status, data: d }; };
  const s = await call('POST', '/api/auth/code', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login' });
  await call('POST', '/api/auth/verify', { channel: 'email', target: 'ceo@busanda.co.tz', purpose: 'staff_login', code: s.data.dev_code });
  const r = (await call('GET', '/api/office/reports/visitors?days=30')).data;
  assert.equal(r.visitors, 3, 'website visitors (staff page not counted)'); assert.equal(r.visits, 4);
  assert.equal(r.today_visitors, 3); assert.equal(r.new_visitors, 3);
  assert.equal(r.staff_visitors, 1);
  assert.equal(r.install_clickers, 2); assert.equal(r.clicked_then_installed, 1, 'A tapped and installed; C only tapped');
  assert.equal(r.installs, 2, 'Android install + iPhone opened from the home screen'); assert.equal(r.installs_all_time, 2);
  assert.equal(r.app_users, 1); assert.equal(r.app_opens, 2);
  assert.equal(r.app_page_visitors, 1);
  const src = Object.fromEntries(r.sources.map((x) => [x.k, x.u]));
  assert.equal(src.WhatsApp, 1); assert.equal(src['QR code'], 1); assert.equal(src.Google, 1);
  const dev = Object.fromEntries(r.devices.map((x) => [x.k, x.u])); assert.equal(dev.phone, 2); assert.equal(dev.computer, 1);
  assert.deepEqual(r.shares, [{ k: 'whatsapp', v: 1 }]);
  assert.equal(r.series.length, 30); assert.equal(r.series.at(-1).visitors, 3); assert.equal(r.series.at(-1).installs, 2);
  assert.equal((await call('GET', '/api/office/reports/visitors?days=7')).data.series.length, 7);
});
