const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-ceo-'));
Object.assign(process.env, { DATA_DIR: dir, CEO_EMAIL: ' CEO@Busanda.co.tz ', CEO_PHONE: '0713 000 111', SECRET_KEY: 'x'.repeat(40), NODE_ENV: 'test' });
if (process.env.KW_TEST_LIBSQL) process.env.TURSO_DATABASE_URL = 'file:' + path.join(dir, 'test.db');
const { db, ready, ensureCeo } = require('../src/db');
const A = require('../src/auth');

test('the CEO account is created automatically from CEO_EMAIL and CEO_PHONE', async () => {
  await ready;
  const ceos = await db.prepare('SELECT * FROM users WHERE is_ceo = 1').all();
  assert.equal(ceos.length, 1);
  const c = ceos[0];
  assert.equal(c.kind, 'staff'); assert.equal(c.status, 'active');
  assert.equal(c.email, 'ceo@busanda.co.tz'); assert.equal(c.email_verified, 1);
  assert.equal(c.phone, '+255713000111'); assert.equal(c.phone_verified, 1);
  await ensureCeo(); assert.equal((await db.prepare('SELECT COUNT(*) n FROM users WHERE is_ceo = 1').get()).n, 1, 'runs safely again');
});

test('a half-finished registration with the CEO phone is promoted, not duplicated', async () => {
  await db.prepare('DELETE FROM users WHERE is_ceo = 1').run();
  const id = (await db.prepare("INSERT INTO users (kind, phone, phone_verified, full_name, status, created_at) VALUES ('staff', '+255713000111', 1, 'Pius Kazungu', 'pending', 0)").run()).lastInsertRowid;
  await ensureCeo();
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  assert.equal(u.is_ceo, 1); assert.equal(u.status, 'active'); assert.equal(u.full_name, 'Pius Kazungu');
  assert.equal(u.email, 'ceo@busanda.co.tz', 'the CEO e-mail is added so a code can go there too');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM users').get()).n, 1);
  const other = (await db.prepare("INSERT INTO users (kind, phone, phone_verified, full_name, status, created_at) VALUES ('staff', '+255713999999', 1, 'X', 'pending', 0)").run()).lastInsertRowid;
  assert.equal(await A.maybeMakeCeo(other), false, 'only one CEO');
});
