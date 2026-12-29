// Integrations: API keys (for the REST API and the MCP server) and outgoing webhooks.
// Keys are shown once and stored only as a SHA-256 fingerprint. Webhooks are signed with HMAC-SHA256.
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const { db, now, audit } = require('./db');
const { HttpError, bad, str } = require('./util');

const SCOPES = [
  ['products:read', 'Read loan products'],
  ['borrowers:read', 'Read borrowers (names, phones, account numbers, status)'],
  ['loans:read', 'Read loans, balances and repayment schedules'],
  ['payments:read', 'Read repayments'],
  ['payments:write', 'Record repayments (e.g. from mobile money or the bank)'],
  ['reports:read', 'Read the business summary (portfolio, collections, arrears)'],
  ['leads:write', 'Add prospects to the CRM (e.g. from a website form)'],
];
const SCOPE_KEYS = SCOPES.map((s) => s[0]);
const EVENTS = [
  ['payment.recorded', 'A repayment was recorded'],
  ['payment.reported', 'A customer reported a Lipa Namba payment (waiting for a cashier to confirm)'],
  ['application.received', 'A loan application came in from the website form'],
  ['loan.applied', 'A loan application was made (office, customer portal or API)'],
  ['loan.approved', 'A loan was approved'],
  ['loan.rejected', 'A loan was rejected'],
  ['loan.disbursed', 'A loan was paid out'],
  ['lead.created', 'A prospect was added through the API'],
];
const EVENT_KEYS = EVENTS.map((e) => e[0]);

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ------------------------------------------------------------------ API keys
async function createKey({ name, scopes, userId, days }) {
  name = str(name, 60); if (!name) throw bad('Give the key a name, e.g. "M-Pesa connector"');
  const sc = [...new Set((Array.isArray(scopes) ? scopes : []).filter((s) => SCOPE_KEYS.includes(s)))];
  if (!sc.length) throw bad('Choose at least one permission for this key');
  const secret = 'kw_live_' + crypto.randomBytes(24).toString('base64url');
  const exp = Number(days) > 0 ? now() + Math.min(Number(days), 3650) * 864e5 : null;
  const id = (await db.prepare('INSERT INTO api_keys (name, prefix, key_hash, scopes, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
    .run(name, secret.slice(0, 14), sha(secret), JSON.stringify(sc), userId, now(), exp)).lastInsertRowid;
  await audit(userId, 'Created API key', `${name} (${secret.slice(0, 14)}…): ${sc.join(', ')}`);
  return { id, key: secret, prefix: secret.slice(0, 14), scopes: sc, expires_at: exp };
}
async function listKeys() {
  return (await db.prepare('SELECT id, name, prefix, scopes, created_at, last_used_at, revoked_at, expires_at, (SELECT full_name FROM users WHERE id = created_by) created_by_name FROM api_keys ORDER BY id DESC').all())
    .map((k) => ({ ...k, scopes: JSON.parse(k.scopes) }));
}
async function revokeKey(id, userId) {
  const k = await db.prepare('SELECT * FROM api_keys WHERE id = ?').get(Number(id)); if (!k) throw new HttpError(404, 'Not found');
  if (!k.revoked_at) await db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ?').run(now(), k.id);
  await audit(userId, 'Revoked API key', `${k.name} (${k.prefix}…)`);
}

/** Finds the key from "Authorization: Bearer kw_live_…" (or X-API-Key). Throws 401 when missing or invalid. */
async function keyFrom(req) {
  const h = String(req.get('Authorization') || '');
  const raw = (h.match(/^Bearer\s+(\S+)$/i) || [])[1] || String(req.get('X-API-Key') || '');
  if (!raw.startsWith('kw_live_')) throw new HttpError(401, 'Send your API key as "Authorization: Bearer kw_live_…"');
  const k = await db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(sha(raw));
  if (!k || !safeEqual(k.key_hash, sha(raw))) throw new HttpError(401, 'This API key is not valid');
  if (k.revoked_at) throw new HttpError(401, 'This API key has been revoked');
  if (k.expires_at && k.expires_at < now()) throw new HttpError(401, 'This API key has expired');
  const owner = await db.prepare("SELECT * FROM users WHERE id = ? AND kind = 'staff' AND status = 'active'").get(k.created_by);
  if (!owner) throw new HttpError(401, 'The person who created this key no longer has access. Create a new key.');
  if (!k.last_used_at || now() - k.last_used_at > 60e3) await db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now(), k.id);
  return { id: k.id, name: k.name, prefix: k.prefix, scopes: new Set(JSON.parse(k.scopes)), owner };
}
const apiAuth = async (req, res, next) => { try { req.apiKey = await keyFrom(req); next(); } catch (e) { next(e); } };
function needScope(key, scope) { if (!key.scopes.has(scope)) throw new HttpError(403, `This API key does not have the "${scope}" permission`); }

// ------------------------------------------------------------------ webhooks
const PRIVATE = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^::1$/, /^f[cd]/i, /^fe80:/i, /^::ffff:(127|10|192\.168|169\.254)\./i, /^::$/];
/** Webhook addresses must be public https sites (never this server's own network). */
async function checkUrl(u) {
  let url; try { url = new URL(String(u || '')); } catch { throw bad('Enter the full address, starting with https://'); }
  const testing = process.env.NODE_ENV === 'test' && url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'https:' && !testing) throw bad('The webhook address must start with https://');
  if (url.username || url.password) throw bad('Do not put a user name or password in the address');
  if (testing) return url;
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(url.hostname)) throw bad('This address is not allowed');
  const addrs = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true }).catch(() => { throw bad('This address could not be found'); });
  if (addrs.some((a) => PRIVATE.some((re) => re.test(a.address)))) throw bad('This address points to a private network and is not allowed');
  return url;
}
async function addWebhook({ url, events, userId }) {
  const u = await checkUrl(url);
  const ev = [...new Set((Array.isArray(events) ? events : []).filter((e) => EVENT_KEYS.includes(e)))];
  if (!ev.length) throw bad('Choose at least one event');
  const secret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
  const id = (await db.prepare('INSERT INTO webhooks (url, events, secret, active, created_by, created_at) VALUES (?,?,?,1,?,?)').run(u.href, JSON.stringify(ev), secret, userId, now())).lastInsertRowid;
  await audit(userId, 'Added webhook', `${u.origin} – ${ev.join(', ')}`);
  return { id, secret };
}
async function listWebhooks() {
  return (await db.prepare('SELECT id, url, events, active, created_at, last_status, last_at FROM webhooks ORDER BY id DESC').all()).map((w) => ({ ...w, events: JSON.parse(w.events) }));
}
async function removeWebhook(id, userId) {
  const w = await db.prepare('SELECT * FROM webhooks WHERE id = ?').get(Number(id)); if (!w) throw new HttpError(404, 'Not found');
  await db.prepare('DELETE FROM webhook_deliveries WHERE webhook_id = ?').run(w.id);
  await db.prepare('DELETE FROM webhooks WHERE id = ?').run(w.id);
  await audit(userId, 'Removed webhook', new URL(w.url).origin);
}
const sign = (secret, ts, body) => 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');

async function attempt(d) {
  const w = await db.prepare('SELECT * FROM webhooks WHERE id = ?').get(d.webhook_id);
  if (!w || !w.active) return;
  const ts = Math.floor(Date.now() / 1000);
  let status = 0, ok = false;
  try {
    await checkUrl(w.url); // the address may now point somewhere private
    const r = await fetch(w.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'KUWEZESHANA-Webhooks/1', 'X-Kuwezeshana-Event': d.event, 'X-Kuwezeshana-Delivery': String(d.id), 'X-Kuwezeshana-Timestamp': String(ts), 'X-Kuwezeshana-Signature': sign(w.secret, ts, d.body) },
      body: d.body });
    status = r.status; ok = r.status >= 200 && r.status < 300;
  } catch { status = 0; }
  const tries = d.attempts + 1;
  const backoff = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, 12 * 3600e3][Math.min(tries - 1, 4)];
  await db.prepare('UPDATE webhook_deliveries SET attempts = ?, last_status = ?, delivered_at = ?, next_at = ? WHERE id = ?').run(tries, status, ok ? now() : null, ok || tries >= 6 ? null : now() + backoff, d.id);
  await db.prepare('UPDATE webhooks SET last_status = ?, last_at = ? WHERE id = ?').run(status, now(), w.id);
}
let waitUntil = (p) => p; try { ({ waitUntil } = require('@vercel/functions')); } catch { /* not on Vercel */ }
const pending = new Set();
/** Records an event and sends it to every webhook that listens for it (in the background, retried later if it fails). */
async function emit(event, data) {
  if (!EVENT_KEYS.includes(event)) return;
  const hooks = (await db.prepare('SELECT id, events FROM webhooks WHERE active = 1').all()).filter((w) => JSON.parse(w.events).includes(event));
  if (!hooks.length) return;
  const body = JSON.stringify({ event, created_at: new Date().toISOString(), data });
  for (const w of hooks) {
    const id = (await db.prepare('INSERT INTO webhook_deliveries (webhook_id, event, body, attempts, created_at, next_at) VALUES (?,?,?,0,?,?)').run(w.id, event, body, now(), now())).lastInsertRowid;
    const d = await db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(id);
    const p = attempt(d).catch(() => {}).finally(() => pending.delete(p)); pending.add(p);
    try { waitUntil(p); } catch { /* not inside a request */ }
  }
}
/** Retries failed deliveries (run by housekeeping) and keeps 30 days of history. */
async function retryWebhooks() {
  const due = await db.prepare('SELECT * FROM webhook_deliveries WHERE delivered_at IS NULL AND next_at IS NOT NULL AND next_at <= ? ORDER BY id LIMIT 200').all(now());
  for (const d of due) await attempt(d);
  await db.prepare('DELETE FROM webhook_deliveries WHERE created_at < ?').run(now() - 30 * 864e5);
  return due.length;
}
const settle = () => Promise.allSettled([...pending]); // for tests
async function testWebhook(id) {
  const w = await db.prepare('SELECT * FROM webhooks WHERE id = ?').get(Number(id)); if (!w) throw new HttpError(404, 'Not found');
  const body = JSON.stringify({ event: 'ping', created_at: new Date().toISOString(), data: { message: 'Test from KUWEZESHANA' } });
  const did = (await db.prepare("INSERT INTO webhook_deliveries (webhook_id, event, body, attempts, created_at, next_at) VALUES (?, 'ping', ?, 5, ?, NULL)").run(w.id, body, now())).lastInsertRowid;
  await attempt(await db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(did));
  return (await db.prepare('SELECT last_status FROM webhook_deliveries WHERE id = ?').get(did)).last_status;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, last_used_at INTEGER, revoked_at INTEGER, expires_at INTEGER
);
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY, url TEXT NOT NULL, events TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL, last_status INTEGER, last_at INTEGER
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY, webhook_id INTEGER NOT NULL REFERENCES webhooks(id), event TEXT NOT NULL, body TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, last_status INTEGER, created_at INTEGER NOT NULL, delivered_at INTEGER, next_at INTEGER
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(next_at);
-- Lipa Namba: a customer reports a payment (transaction ID); a cashier confirms it into a real repayment
CREATE TABLE IF NOT EXISTS payment_claims (
  id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id), borrower_id INTEGER NOT NULL REFERENCES borrowers(id),
  amount INTEGER NOT NULL CHECK (amount > 0), provider TEXT NOT NULL, ref TEXT NOT NULL, paid_on TEXT NOT NULL, payer_phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  created_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, note TEXT, receipt_no TEXT
);
CREATE INDEX IF NOT EXISTS payment_claims_status ON payment_claims(status);
`;

module.exports = { SCOPES, SCOPE_KEYS, EVENTS, EVENT_KEYS, SCHEMA, createKey, listKeys, revokeKey, keyFrom, apiAuth, needScope, addWebhook, listWebhooks, removeWebhook, testWebhook, emit, retryWebhooks, settle, sign, checkUrl };
