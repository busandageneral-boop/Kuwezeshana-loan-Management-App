const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kw-ceo-'));
Object.assign(process.env, { DATA_DIR: dir, CEO_EMAIL: 'ceo@busanda.co.tz', CEO_PHONE: '0713 000 111', SECRET_KEY: 'x'.repeat(40), NODE_ENV: 'test' });
const { db, ready } = require('../src/db');
const A = require('../src/auth');

test('a staff member who registered by phone becomes CEO when the phone matches CEO_PHONE', async () => {
  await ready;
  const ins = (phone, verified) => db.prepare("INSERT INTO users (kind, phone, phone_verified, full_name, status, created_at) VALUES ('staff', ?, ?, 'X', 'pending', 0)").run(phone, verified);
  const other = (await ins('+255713999999', 1)).lastInsertRowid;
  assert.equal(await A.maybeMakeCeo(other), false, 'a different phone is not the CEO');
  const unverified = (await ins('+255713000111', 0)).lastInsertRowid;
  assert.equal(await A.maybeMakeCeo(unverified), false, 'an unverified phone is not trusted');
  await db.prepare('UPDATE users SET phone = NULL WHERE id = ?').run(unverified);
  const ceo = (await ins('+255713000111', 1)).lastInsertRowid;
  assert.equal(await A.maybeMakeCeo(ceo), true);
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(ceo);
  assert.equal(u.is_ceo, 1); assert.equal(u.status, 'active');
  assert.equal(await A.maybeMakeCeo(other), false, 'only one CEO');
});
