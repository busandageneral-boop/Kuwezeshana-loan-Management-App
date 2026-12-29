// Sign-in: sessions, one-time codes (SMS / e-mail), passwords, authenticator codes (TOTP), Google.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, now, getSetting, audit } = require('./db');
const { HttpError, forbidden, device, normPhone, normEmail } = require('./util');

const PEPPER = process.env.SECRET_KEY || '';
if (!PEPPER || PEPPER.length < 32) {
  if (process.env.NODE_ENV === 'production') throw new Error('Set SECRET_KEY (at least 32 random characters) in the environment before starting in production.');
  console.warn('[warning] SECRET_KEY is not set: using a temporary key (sessions end when the server restarts).');
}
const KEY = PEPPER || crypto.randomBytes(32).toString('hex');
const sha = (s) => crypto.createHmac('sha256', KEY).update(String(s)).digest('hex');
const rand = (n = 32) => crypto.randomBytes(n).toString('base64url');
const SECURE = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1';
const COOKIE = SECURE ? '__Host-kw_sid' : 'kw_sid';

// ------------------------------------------------------------------ sessions
const ABSOLUTE_MS = 12 * 3600e3;
// ------------------------------------------------------------------ remembered devices (30 days)
const TRUST_COOKIE = SECURE ? '__Host-kw_td' : 'kw_td';
const TRUST_MS = 30 * 864e5;
async function isTrustedDevice(req, userId) {
  const tok = req.cookies?.[TRUST_COOKIE];
  if (!tok) return false;
  return !!(await db.prepare('SELECT 1 FROM trusted_devices WHERE token_hash = ? AND user_id = ? AND expires_at > ?').get(sha(tok), userId, now()));
}
async function trustDevice(req, res, userId) {
  const tok = rand(32), t = now();
  await db.prepare('INSERT INTO trusted_devices (token_hash, user_id, device, created_at, expires_at) VALUES (?,?,?,?,?)').run(sha(tok), userId, device(req), t, t + TRUST_MS);
  res.cookie(TRUST_COOKIE, tok, { httpOnly: true, secure: SECURE, sameSite: 'strict', path: '/', maxAge: TRUST_MS });
}
const forgetDevices = async (userId) => db.prepare('DELETE FROM trusted_devices WHERE user_id = ?').run(userId);

async function createSession(res, req, user, { mfaOk = false } = {}) {
  const token = rand(32), csrf = rand(24), t = now();
  if (!mfaOk && user.kind === 'staff' && await isTrustedDevice(req, user.id)) mfaOk = true;
  await db.prepare('INSERT INTO sessions (id_hash, user_id, csrf, mfa_ok, created_at, last_seen, expires_at, ip, device) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(sha(token), user.id, csrf, mfaOk ? 1 : 0, t, t, t + ABSOLUTE_MS, req.ip, device(req));
  res.cookie(COOKIE, token, { httpOnly: true, secure: SECURE, sameSite: 'strict', path: '/', maxAge: ABSOLUTE_MS });
  await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(t, user.id);
  return csrf;
}
async function endSession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) await db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha(token));
  res.clearCookie(COOKIE, { path: '/', secure: SECURE, sameSite: 'strict', httpOnly: true });
}
const endAllSessions = async (userId) => { await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId); await forgetDevices(userId); };

/** Loads req.user and req.session from the cookie, enforcing idle and absolute timeouts. */
async function loadSession(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  const s = await db.prepare('SELECT * FROM sessions WHERE id_hash = ?').get(sha(token));
  if (!s) { res.clearCookie(COOKIE, { path: '/' }); return next(); }
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
  const sec = await getSetting('security');
  const idle = (u?.kind === 'staff' ? sec.staff_idle_minutes : sec.customer_idle_minutes) * 60e3;
  const t = now();
  if (!u || t > s.expires_at || t - s.last_seen > idle) {
    await db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(s.id_hash);
    if (u) await logEvent(u.id, 'idle_timeout', req);
    res.clearCookie(COOKIE, { path: '/' });
    req.sessionExpired = true;
    return next();
  }
  if (t - s.last_seen > 30e3) await db.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?').run(t, s.id_hash);
  req.session = s; req.user = u;
  next();
}

/** Every change (POST/PUT/DELETE) must carry the session's CSRF token in the X-KW-CSRF header. */
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.session) return next(); // unauthenticated endpoints are rate-limited instead
  if (req.get('X-KW-CSRF') !== req.session.csrf) return next(new HttpError(403, 'Security check failed. Reload the page and try again.'));
  next();
}

async function logEvent(userId, event, req, detail = '') {
  await db.prepare('INSERT INTO login_events (user_id, at, event, ip, device, detail) VALUES (?,?,?,?,?,?)').run(userId ?? null, now(), event, req?.ip || '', req ? device(req) : '', String(detail).slice(0, 300));
}

// ------------------------------------------------------------------ permissions
/** All role keys of a staff member: the main role first, then any others. */
function rolesOf(u) { let more = []; try { more = JSON.parse(u.roles || '[]'); } catch {} return [...new Set([u.role, ...more].filter(Boolean))]; }
async function permsOf(u) {
  if (!u || u.kind !== 'staff' || u.status !== 'active') return new Set();
  if (u.is_ceo) return new Set(['*']);
  // A staff member can hold several roles: their permissions are everything those roles allow, plus any extras.
  const keys = rolesOf(u), out = new Set(JSON.parse(u.extra_perms || '[]'));
  for (const k of keys) { const r = await db.prepare('SELECT perms FROM roles WHERE key = ?').get(k); if (r) for (const p of JSON.parse(r.perms)) out.add(p); }
  return out;
}
const can = async (u, p) => { const s = await permsOf(u); return s.has('*') || s.has(p); };

async function withinHours(u) {
  const sec = await getSetting('security');
  if (u.is_ceo || !sec.staff_hours_start || !sec.staff_hours_end) return true;
  const n = new Date(Date.now() + 3 * 3600e3).toISOString().slice(11, 16);
  return sec.staff_hours_start <= sec.staff_hours_end ? n >= sec.staff_hours_start && n <= sec.staff_hours_end : n >= sec.staff_hours_start || n <= sec.staff_hours_end;
}

function requireCustomer(req, res, next) {
  if (!req.user) return next(new HttpError(401, req.sessionExpired ? 'You were signed out after a period of no activity. Please sign in again.' : 'Please sign in'));
  if (req.user.kind !== 'customer' || req.user.status !== 'active') return next(forbidden('This page is for customers'));
  next();
}
/** Staff who are active, passed two-step sign-in and are within working hours. */
async function requireStaff(req, res, next) {
  if (!req.user) return next(new HttpError(401, req.sessionExpired ? 'You were signed out after a period of no activity. Please sign in again.' : 'Please sign in'));
  const u = req.user;
  if (u.kind !== 'staff') return next(forbidden('This page is for staff'));
  if (u.status !== 'active') return next(forbidden(u.status === 'pending' ? 'Your account is waiting for onboarding and CEO approval' : 'Your account is deactivated'));
  if ((await getSetting('security')).require_mfa && !req.session.mfa_ok) return next(new HttpError(401, 'Enter the code we sent to your phone or e-mail first'));
  if (!(await withinHours(u))) return next(forbidden('Staff access is closed outside working hours'));
  req.perms = await permsOf(u);
  next();
}
const need = (...ps) => (req, res, next) => (ps.some((p) => req.perms.has('*') || req.perms.has(p)) ? next() : next(forbidden()));

// ------------------------------------------------------------------ one-time codes
const OTP_TTL = 10 * 60e3;
async function issueOtp(channel, target, purpose, meta = null) {
  const recent = await db.prepare('SELECT created_at FROM otps WHERE target = ? AND purpose = ? ORDER BY id DESC LIMIT 1').get(target, purpose);
  if (recent && now() - recent.created_at < 60e3) throw new HttpError(429, 'Please wait a minute before asking for a new code');
  const hourCount = (await db.prepare('SELECT COUNT(*) c FROM otps WHERE target = ? AND created_at > ?').get(target, now() - 3600e3)).c;
  if (hourCount >= 6) throw new HttpError(429, 'Too many codes requested. Try again in an hour.');
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await db.prepare('UPDATE otps SET used = 1 WHERE target = ? AND purpose = ? AND used = 0').run(target, purpose);
  await db.prepare('INSERT INTO otps (channel, target, purpose, code_hash, meta, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
    .run(channel, target, purpose, sha(`${target}|${purpose}|${code}`), meta ? JSON.stringify(meta) : null, now(), now() + OTP_TTL);
  return code;
}
/** Returns the stored meta (or {}) when the code is right; throws otherwise. Five tries per code. */
async function checkOtp(target, purpose, code) {
  const o = await db.prepare('SELECT * FROM otps WHERE target = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1').get(target, purpose);
  if (!o || now() > o.expires_at) throw new HttpError(400, 'The code has expired. Ask for a new one.');
  if (o.attempts >= 5) throw new HttpError(429, 'Too many wrong codes. Ask for a new one.');
  const ok = crypto.timingSafeEqual(Buffer.from(o.code_hash), Buffer.from(sha(`${target}|${purpose}|${String(code || '').replace(/\D/g, '')}`)));
  if (!ok) { await db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(o.id); throw new HttpError(400, `Wrong code. ${4 - o.attempts} tries left.`); }
  await db.prepare('UPDATE otps SET used = 1 WHERE id = ?').run(o.id);
  return o.meta ? JSON.parse(o.meta) : {};
}

// ------------------------------------------------------------------ passwords
const WEAK = ['password', '12345678', 'qwerty', 'kuwezeshana', 'busanda', 'tanzania', 'karibu', 'admin'];
function passwordProblem(pw, ident = '') {
  pw = String(pw || '');
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 128) return 'Use at most 128 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.';
  const low = pw.toLowerCase();
  if (WEAK.some((w) => low.includes(w))) return 'Do not use common words such as the company or project name.';
  const name = String(ident).split('@')[0].toLowerCase();
  if (name.length > 2 && low.includes(name)) return 'Do not put your e-mail name in the password.';
  return '';
}
const hashPassword = (pw) => bcrypt.hashSync(pw, 12);
const checkPassword = (pw, hash) => !!hash && bcrypt.compareSync(String(pw || ''), hash);

// ------------------------------------------------------------------ authenticator codes (RFC 6238 TOTP)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) { let bits = 0, v = 0, out = ''; for (const b of buf) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; }
function b32decode(s) { let bits = 0, v = 0; const out = []; for (const c of s.replace(/=+$/, '').toUpperCase()) { const i = B32.indexOf(c); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
function totpAt(secret, step) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
function totpVerify(secret, code) {
  const c = String(code || '').replace(/\D/g, ''); if (c.length !== 6 || !secret) return false;
  const step = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(totpAt(secret, step + d)), Buffer.from(c)));
}
const newTotpSecret = () => b32encode(crypto.randomBytes(20));

// Encrypt authenticator secrets at rest with the server key.
function seal(text) { const iv = crypto.randomBytes(12); const k = crypto.createHash('sha256').update(KEY).digest(); const c = crypto.createCipheriv('aes-256-gcm', k, iv); const e = Buffer.concat([c.update(text, 'utf8'), c.final()]); return [iv, c.getAuthTag(), e].map((b) => b.toString('base64url')).join('.'); }
function unseal(s) { if (!s) return ''; const [iv, tag, e] = s.split('.').map((x) => Buffer.from(x, 'base64url')); const k = crypto.createHash('sha256').update(KEY).digest(); const d = crypto.createDecipheriv('aes-256-gcm', k, iv); d.setAuthTag(tag); return Buffer.concat([d.update(e), d.final()]).toString('utf8'); }

// ------------------------------------------------------------------ Google
let googleClient = null;
if (process.env.GOOGLE_CLIENT_ID) { const { OAuth2Client } = require('google-auth-library'); googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID); }
async function verifyGoogle(credential) {
  if (!googleClient) throw new HttpError(400, 'Google sign-in is not set up on this server');
  const t = await googleClient.verifyIdToken({ idToken: String(credential || ''), audience: process.env.GOOGLE_CLIENT_ID }).catch(() => null);
  const p = t?.getPayload();
  if (!p || !p.email_verified) throw new HttpError(400, 'Google could not confirm this account');
  return { sub: p.sub, email: String(p.email).toLowerCase(), name: p.name || '' };
}

// ------------------------------------------------------------------ CEO
/** The first staff account whose e-mail equals CEO_EMAIL becomes the CEO (only if there is no CEO yet). */
/** The CEO is recognised by CEO_EMAIL (a verified e-mail) or CEO_PHONE (a verified phone), whichever they
 *  registered with. Only while no CEO exists yet: after that, the CEO manages everyone else. */
function isCeoIdentity(u) {
  const ceoEmail = normEmail(process.env.CEO_EMAIL || '');
  const ceoPhone = normPhone(process.env.CEO_PHONE || '');
  return (ceoEmail && u.email && u.email === ceoEmail && !!u.email_verified) || (ceoPhone && u.phone && u.phone === ceoPhone && !!u.phone_verified);
}
async function maybeMakeCeo(userId) {
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u || u.kind !== 'staff' || u.is_ceo || !isCeoIdentity(u)) return false;
  return db.transaction(async () => {
    if (await db.prepare('SELECT 1 FROM users WHERE is_ceo = 1').get()) return false;
    await db.prepare("UPDATE users SET is_ceo = 1, status = 'active', role = NULL WHERE id = ?").run(userId);
    await audit(userId, 'CEO account created', u.email || u.phone);
    return true;
  })();
}

module.exports = { rolesOf, createSession, endSession, endAllSessions, loadSession, csrfGuard, logEvent, permsOf, can, withinHours, requireCustomer, requireStaff, need,
  issueOtp, checkOtp, passwordProblem, hashPassword, checkPassword, totpVerify, totpAt, newTotpSecret, seal, unseal, verifyGoogle, maybeMakeCeo, COOKIE, trustDevice, isTrustedDevice, forgetDevices, sha, rand };
