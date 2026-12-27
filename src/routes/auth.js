// Sign-in and account creation for customers and staff.
const express = require('express');
const QRCode = require('qrcode');
const { db, now, getSetting, audit } = require('../db');
const A = require('../auth');
const { sendCode, providerReady } = require('../notify');
const { HttpError, bad, forbidden, normPhone, isEmail, normEmail, str, wrap } = require('../util');

const r = require('../util').asyncRouter(express.Router());
const SHOW_CODES = process.env.NODE_ENV !== 'production' && process.env.DEV_SHOW_CODES === '1';

function target(channel, value) {
  if (channel === 'sms') { const p = normPhone(value); if (!p) throw bad('Enter a valid Tanzanian mobile number, e.g. 0712 345 678'); return p; }
  if (channel === 'email') { const e = normEmail(value); if (!isEmail(e)) throw bad('Enter a valid e-mail address'); return e; }
  throw bad('Choose phone or e-mail');
}
const byTarget = async (channel, t) => db.prepare(`SELECT * FROM users WHERE ${channel === 'sms' ? 'phone' : 'email'} = ?`).get(t);
const ROLES = async () => (await db.prepare('SELECT key FROM roles').all()).map((x) => x.key);

async function staffMeta(body) {
  const m = { full_name: str(body.full_name, 120), phone: normPhone(body.phone), role_requested: str(body.role_requested, 30), admin_request: !!body.admin_request };
  if (m.full_name.split(/\s+/).filter(Boolean).length < 2) throw bad('Enter your full name (at least two names)');
  if (!(await ROLES()).includes(m.role_requested)) throw bad('Choose your position');
  if (body.password) { const p = A.passwordProblem(body.password, body.email || ''); if (p) throw bad(p); m.password_hash = A.hashPassword(body.password); }
  return m;
}

async function publicUser(u, s) {
  if (!u) return null;
  const perms = [...(await A.permsOf(u))];
  const passkeys = u.kind === 'staff' ? (await db.prepare('SELECT COUNT(*) n FROM passkeys WHERE user_id = ?').get(u.id)).n : 0;
  return {
    id: u.id, kind: u.kind, full_name: u.full_name, email: u.email, phone: u.phone, phone_verified: !!u.phone_verified, status: u.status,
    is_ceo: !!u.is_ceo, role: u.role, role_requested: u.role_requested, admin_request: !!u.admin_request, perms,
    mfa_enabled: !!u.totp_enabled || passkeys > 0, has_totp: !!u.totp_enabled, passkeys, mfa_ok: !!s?.mfa_ok, has_password: !!u.password_hash, within_hours: u.kind === 'staff' ? await A.withinHours(u) : true,
  };
}

// Who am I (also gives the CSRF token for changes)
r.get('/session', async (req, res) => {
  const sec = await getSetting('security');
  res.json({
    user: await publicUser(req.user, req.session), csrf: req.session?.csrf || null, expired: !!req.sessionExpired,
    require_mfa: !!sec.require_mfa, idle_minutes: req.user?.kind === 'staff' ? sec.staff_idle_minutes : sec.customer_idle_minutes,
    google_client_id: process.env.GOOGLE_CLIENT_ID || null, providers: providerReady, dev_codes: SHOW_CODES,
  });
});

// Step 1: send a code. purpose: customer | staff_login | staff_signup | reset
r.post('/code', wrap(async (req, res) => {
  const { channel, purpose } = req.body;
  if (!['customer', 'staff_login', 'staff_signup', 'reset'].includes(purpose)) throw bad('Unknown request');
  const t = target(channel, req.body.target);
  const u = await byTarget(channel, t);
  let meta = null;
  if (purpose === 'customer' && u && u.kind === 'staff') throw bad('This phone or e-mail belongs to a staff account. Use the staff portal.');
  if (purpose === 'staff_signup') {
    if (u) throw bad(u.kind === 'staff' ? 'An account with this phone or e-mail already exists. Sign in instead.' : 'This phone or e-mail is used by a customer account. Use another one for staff work.');
    meta = await staffMeta({ ...req.body, email: channel === 'email' ? t : '' });
    if (channel === 'sms') meta.phone = t;
  }
  // For sign-in and reset we answer the same way whether or not the account exists (no account fishing).
  const send = purpose === 'customer' || purpose === 'staff_signup' || (u && u.kind === 'staff');
  let code = null;
  if (send) { code = await A.issueOtp(channel, t, purpose, meta); await sendCode(channel, t, code, purpose); }
  res.json({ ok: true, sent_to: t, ...(SHOW_CODES && code ? { dev_code: code } : {}) });
}));

// Step 2: check the code and sign in (creating the account when it is new)
r.post('/verify', wrap(async (req, res) => {
  const { channel, purpose, code } = req.body;
  const t = target(channel, req.body.target);
  if (!['customer', 'staff_login', 'staff_signup'].includes(purpose)) throw bad('Unknown request');
  const meta = await A.checkOtp(t, purpose, code);
  const col = channel === 'sms' ? 'phone' : 'email', vcol = channel === 'sms' ? 'phone_verified' : 'email_verified';
  let u = await byTarget(channel, t);
  if (purpose === 'customer') {
    if (u && u.kind !== 'customer') throw bad('This phone or e-mail belongs to a staff account. Use the staff portal.');
    if (!u) { const id = (await db.prepare(`INSERT INTO users (kind, ${col}, ${vcol}, status, created_at) VALUES ('customer', ?, 1, 'active', ?)`).run(t, now())).lastInsertRowid; u = await db.prepare('SELECT * FROM users WHERE id = ?').get(id); await A.logEvent(u.id, 'customer_signup', req, channel); }
    else await db.prepare(`UPDATE users SET ${vcol} = 1 WHERE id = ?`).run(u.id);
    if (u.status !== 'active') throw forbidden('This account is closed. Contact customer service.');
  } else if (purpose === 'staff_signup') {
    if (u) throw bad('An account with this phone or e-mail already exists. Sign in instead.');
    const id = (await db.prepare(`INSERT INTO users (kind, ${col}, ${vcol}, full_name, phone, phone_verified, status, role_requested, admin_request, password_hash, created_at)
      VALUES ('staff', ?, 1, ?, ?, ?, 'pending', ?, ?, ?, ?)`).run(t, meta.full_name, channel === 'sms' ? t : meta.phone || null, channel === 'sms' ? 1 : 0, meta.role_requested, meta.admin_request ? 1 : 0, meta.password_hash || null, now())).lastInsertRowid;
    u = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!await A.maybeMakeCeo(u.id)) await audit(u.id, meta.admin_request ? 'Administrator account requested' : 'Staff account requested', `${meta.full_name} ${t} – ${meta.role_requested}`);
    u = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  } else {
    if (!u || u.kind !== 'staff') throw bad('No staff account with these details');
    await db.prepare(`UPDATE users SET ${vcol} = 1 WHERE id = ?`).run(u.id);
    await A.maybeMakeCeo(u.id); u = await db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    if (u.status === 'inactive') throw forbidden('Your account is deactivated. Contact the CEO.');
  }
  const csrf = await A.createSession(res, req, u);
  await A.logEvent(u.id, 'signin', req, 'code by ' + channel);
  res.json({ ok: true, csrf, user: await publicUser(u, { mfa_ok: 0 }) });
}));

// Staff: password sign-in (locks for 15 minutes after 5 wrong passwords, doubling each time)
r.post('/password', wrap(async (req, res) => {
  const ident = String(req.body.identifier || '').trim();
  const u = isEmail(normEmail(ident)) ? await db.prepare("SELECT * FROM users WHERE email = ? AND kind = 'staff'").get(normEmail(ident)) : await db.prepare("SELECT * FROM users WHERE phone = ? AND kind = 'staff'").get(normPhone(ident));
  if (u && u.locked_until > now()) throw new HttpError(429, `Too many wrong passwords. Try again after ${new Date(u.locked_until + 3 * 3600e3).toISOString().slice(11, 16)} (Dar es Salaam time), or sign in with a code.`);
  if (!u || !A.checkPassword(req.body.password, u.password_hash)) {
    if (u) {
      const f = u.failed_logins + 1, lock = f >= 5 ? now() + 15 * 60e3 * 2 ** Math.min(Math.floor(f / 5) - 1, 4) : 0;
      await db.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').run(f, lock, u.id);
      await A.logEvent(u.id, 'password_failed', req);
      if (f % 5 === 0) await audit(u.id, 'Security alert', `${f} wrong passwords; account locked for a while`);
    }
    await new Promise((ok) => setTimeout(ok, 400));
    throw bad('Wrong e-mail/phone or password');
  }
  if (u.status === 'inactive') throw forbidden('Your account is deactivated. Contact the CEO.');
  await db.prepare('UPDATE users SET failed_logins = 0, locked_until = 0 WHERE id = ?').run(u.id);
  if (await A.maybeMakeCeo(u.id)) Object.assign(u, await db.prepare('SELECT * FROM users WHERE id = ?').get(u.id));
  const csrf = await A.createSession(res, req, u);
  await A.logEvent(u.id, 'signin', req, 'password');
  res.json({ ok: true, csrf, user: await publicUser(u, { mfa_ok: 0 }) });
}));

// Staff: forgotten password (code to their phone or e-mail first, purpose "reset")
r.post('/password-reset', wrap(async (req, res) => {
  const t = target(req.body.channel, req.body.target);
  await A.checkOtp(t, 'reset', req.body.code);
  const u = await byTarget(req.body.channel, t);
  if (!u || u.kind !== 'staff') throw bad('No staff account with these details');
  const p = A.passwordProblem(req.body.new_password, u.email || ''); if (p) throw bad(p);
  await db.prepare('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = 0 WHERE id = ?').run(A.hashPassword(req.body.new_password), u.id);
  await A.endAllSessions(u.id);
  await A.logEvent(u.id, 'password_reset', req); await audit(u.id, 'Password reset', u.email || u.phone);
  res.json({ ok: true });
}));

// Google ("Continue with Google"). purpose: customer | staff | staff_signup
r.post('/google', wrap(async (req, res) => {
  const g = await A.verifyGoogle(req.body.credential);
  const purpose = req.body.purpose;
  let u = await db.prepare('SELECT * FROM users WHERE google_sub = ?').get(g.sub) || await db.prepare('SELECT * FROM users WHERE email = ?').get(g.email);
  if (purpose === 'customer') {
    if (u && u.kind !== 'customer') throw bad('This Google account belongs to a staff account. Use the staff portal.');
    if (!u) { const id = (await db.prepare("INSERT INTO users (kind, email, email_verified, google_sub, full_name, status, created_at) VALUES ('customer', ?, 1, ?, ?, 'active', ?)").run(g.email, g.sub, g.name, now())).lastInsertRowid; u = await db.prepare('SELECT * FROM users WHERE id = ?').get(id); }
  } else if (purpose === 'staff_signup') {
    if (u) throw bad('An account with this Google e-mail already exists. Sign in instead.');
    const m = await staffMeta(req.body);
    const id = (await db.prepare("INSERT INTO users (kind, email, email_verified, google_sub, full_name, phone, status, role_requested, admin_request, created_at) VALUES ('staff', ?, 1, ?, ?, ?, 'pending', ?, ?, ?)")
      .run(g.email, g.sub, m.full_name, m.phone || null, m.role_requested, m.admin_request ? 1 : 0, now())).lastInsertRowid;
    if (!await A.maybeMakeCeo(id)) await audit(id, m.admin_request ? 'Administrator account requested' : 'Staff account requested', `${m.full_name} ${g.email} (Google) – ${m.role_requested}`);
    u = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  } else {
    if (!u || u.kind !== 'staff') throw bad('No staff account uses this Google e-mail. Create a staff account first.');
    await A.maybeMakeCeo(u.id); u = await db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    if (u.status === 'inactive') throw forbidden('Your account is deactivated. Contact the CEO.');
  }
  await db.prepare('UPDATE users SET google_sub = ?, email_verified = 1 WHERE id = ?').run(g.sub, u.id);
  const csrf = await A.createSession(res, req, u);
  await A.logEvent(u.id, 'signin', req, 'google');
  res.json({ ok: true, csrf, user: await publicUser(u, { mfa_ok: 0 }) });
}));

// Staff: set up the authenticator app (first time) – returns a QR code
r.post('/mfa/setup', wrap(async (req, res) => {
  const u = req.user; if (!u || u.kind !== 'staff') throw new HttpError(401, 'Sign in first');
  if (u.totp_enabled) throw bad('Your authenticator app is already set up');
  const secret = A.newTotpSecret();
  await db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(A.seal(secret), u.id);
  const label = encodeURIComponent(`KUWEZESHANA:${u.email || u.phone}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=KUWEZESHANA&digits=6&period=30`;
  res.json({ secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
}));

// Staff: enter the 6-digit authenticator code
r.post('/mfa/verify', wrap(async (req, res) => {
  const u = req.user; if (!u || u.kind !== 'staff') throw new HttpError(401, 'Sign in first');
  if (u.locked_until > now()) throw new HttpError(429, 'Too many wrong codes. Wait 15 minutes.');
  if (!A.totpVerify(A.unseal(u.totp_secret), req.body.code)) {
    const f = u.failed_logins + 1;
    await db.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').run(f, f >= 5 ? now() + 15 * 60e3 : 0, u.id);
    await A.logEvent(u.id, 'mfa_failed', req);
    if (f === 5) await audit(u.id, 'Security alert', '5 wrong authenticator codes');
    throw bad('That code is not right. Use the newest 6-digit code in your authenticator app.');
  }
  const first = !u.totp_enabled;
  await db.prepare('UPDATE users SET totp_enabled = 1, failed_logins = 0, locked_until = 0 WHERE id = ?').run(u.id);
  await db.prepare('UPDATE sessions SET mfa_ok = 1 WHERE id_hash = ?').run(req.session.id_hash);
  if (req.body.remember) await A.trustDevice(req, res, u.id);
  await A.logEvent(u.id, first ? 'mfa_enrolled' : 'mfa_verified', req);
  res.json({ ok: true });
}));

// Staff waiting for approval: their own onboarding checklist
r.get('/my-onboarding', async (req, res) => {
  if (!req.user || req.user.kind !== 'staff') throw new HttpError(401, 'Sign in first');
  res.json(await require('./office').onboardingStatus(req.user.id));
});

r.post('/logout', async (req, res) => { if (req.user) await A.logEvent(req.user.id, 'signout', req); await A.endSession(req, res); res.json({ ok: true }); });
r.post('/logout-all', async (req, res) => {
  if (!req.user) return res.json({ ok: true });
  await A.logEvent(req.user.id, 'signout_all', req); await audit(req.user.id, 'Signed out on all devices', '');
  await A.endAllSessions(req.user.id); await A.endSession(req, res); res.json({ ok: true });
});

// ------------------------------------------------------------------ passkeys (fingerprint / face / screen lock)
// Free and built into Android, iPhone, Windows and Mac. A passkey proves both "something you have" (the device)
// and "something you are / know" (fingerprint, face or the device PIN), so it counts as both sign-in steps.
const WA = require('@simplewebauthn/server');
const CH_MS = 5 * 60e3;
const rp = (req) => ({ rpID: process.env.PASSKEY_RP_ID || req.hostname, origin: process.env.PASSKEY_ORIGIN || `${req.protocol}://${req.get('host')}` });
async function saveChallenge(challenge, kind, userId) {
  const id = A.rand(18);
  await db.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').run(now());
  await db.prepare('INSERT INTO webauthn_challenges (id_hash, challenge, user_id, kind, expires_at) VALUES (?,?,?,?,?)').run(A.sha(id), challenge, userId || null, kind, now() + CH_MS);
  return id;
}
async function takeChallenge(id, kind) {
  const row = await db.prepare('DELETE FROM webauthn_challenges WHERE id_hash = ? AND kind = ? RETURNING *').get(A.sha(String(id || '')), kind);
  if (!row || row.expires_at < now()) throw bad('That took too long. Please try again.');
  return row;
}
const deviceName = (req) => { const ua = String(req.get('user-agent') || ''); return /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Android/.test(ua) ? 'Android phone' : /Windows/.test(ua) ? 'Windows computer' : /Mac/.test(ua) ? 'Mac' : 'This device'; };
const staffOnly = (req) => { const u = req.user; if (!u || u.kind !== 'staff') throw new HttpError(401, 'Sign in first'); return u; };

// Add a passkey. Allowed after step 1 only while the person has no second step yet (first set-up),
// otherwise only in a fully verified session – so a stolen password alone can never add one.
r.post('/passkey/register-options', wrap(async (req, res) => {
  const u = staffOnly(req);
  const mine = await db.prepare('SELECT cred_id, transports FROM passkeys WHERE user_id = ?').all(u.id);
  if ((u.totp_enabled || mine.length) && !req.session.mfa_ok) throw forbidden('Finish signing in first');
  const opts = await WA.generateRegistrationOptions({
    rpName: 'KUWEZESHANA', rpID: rp(req).rpID, userName: u.email || u.phone || `staff-${u.id}`, userDisplayName: u.full_name || 'Staff',
    userID: new TextEncoder().encode(`kw-${u.id}`), attestationType: 'none',
    excludeCredentials: mine.map((c) => ({ id: c.cred_id, transports: JSON.parse(c.transports) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  res.json({ options: opts, ticket: await saveChallenge(opts.challenge, 'reg', u.id) });
}));
r.post('/passkey/register', wrap(async (req, res) => {
  const u = staffOnly(req);
  const ch = await takeChallenge(req.body.ticket, 'reg');
  if (ch.user_id !== u.id) throw forbidden('Not allowed');
  let v;
  try { v = await WA.verifyRegistrationResponse({ response: req.body.response, expectedChallenge: ch.challenge, expectedOrigin: rp(req).origin, expectedRPID: rp(req).rpID, requireUserVerification: true }); }
  catch (e) { throw bad('This device could not create a passkey: ' + e.message); }
  if (!v.verified) throw bad('This device could not create a passkey');
  const c = v.registrationInfo.credential;
  const first = !u.totp_enabled && !(await db.prepare('SELECT 1 FROM passkeys WHERE user_id = ?').get(u.id));
  await db.prepare('INSERT INTO passkeys (user_id, cred_id, public_key, counter, transports, name, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(u.id, c.id, Buffer.from(c.publicKey).toString('base64url'), c.counter, JSON.stringify(c.transports || []), deviceName(req), now());
  await db.prepare('UPDATE sessions SET mfa_ok = 1 WHERE id_hash = ?').run(req.session.id_hash);
  if (req.body.remember) await A.trustDevice(req, res, u.id);
  await A.logEvent(u.id, 'passkey_added', req, deviceName(req));
  await audit(u.id, 'Passkey added', deviceName(req));
  res.json({ ok: true, first });
}));

// Sign in with a passkey: from the sign-in page (one tap does everything), or as the second step.
r.post('/passkey/options', wrap(async (req, res) => {
  const u = req.user?.kind === 'staff' ? req.user : null;
  const allow = u ? (await db.prepare('SELECT cred_id, transports FROM passkeys WHERE user_id = ?').all(u.id)).map((c) => ({ id: c.cred_id, transports: JSON.parse(c.transports) })) : [];
  const opts = await WA.generateAuthenticationOptions({ rpID: rp(req).rpID, userVerification: 'required', allowCredentials: allow });
  res.json({ options: opts, ticket: await saveChallenge(opts.challenge, 'auth', u?.id) });
}));
r.post('/passkey/verify', wrap(async (req, res) => {
  const ch = await takeChallenge(req.body.ticket, 'auth');
  const credId = String(req.body.response?.id || '');
  const pk = await db.prepare('SELECT * FROM passkeys WHERE cred_id = ?').get(credId);
  if (!pk) throw bad('This passkey is not registered here. Sign in with a code, then add a passkey.');
  if (ch.user_id && ch.user_id !== pk.user_id) throw forbidden('This passkey belongs to a different account');
  let v;
  try {
    v = await WA.verifyAuthenticationResponse({ response: req.body.response, expectedChallenge: ch.challenge, expectedOrigin: rp(req).origin, expectedRPID: rp(req).rpID, requireUserVerification: true,
      credential: { id: pk.cred_id, publicKey: Buffer.from(pk.public_key, 'base64url'), counter: pk.counter, transports: JSON.parse(pk.transports) } });
  } catch (e) { await A.logEvent(pk.user_id, 'passkey_failed', req); throw bad('The passkey could not be confirmed. Try again.'); }
  if (!v.verified) throw bad('The passkey could not be confirmed. Try again.');
  await db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?').run(v.authenticationInfo.newCounter, now(), pk.id);
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(pk.user_id);
  if (u.status === 'inactive') throw forbidden('Your account is deactivated. Contact the CEO.');
  let csrf = null;
  if (req.user?.id === u.id) await db.prepare('UPDATE sessions SET mfa_ok = 1 WHERE id_hash = ?').run(req.session.id_hash);
  else { if (req.user) await A.endSession(req, res); csrf = await A.createSession(res, req, u, { mfaOk: true }); }
  await db.prepare('UPDATE users SET failed_logins = 0, locked_until = 0 WHERE id = ?').run(u.id);
  if (req.body.remember) await A.trustDevice(req, res, u.id);
  await A.logEvent(u.id, 'passkey_signin', req, pk.name);
  res.json({ ok: true, csrf });
}));

// Manage my passkeys and remembered devices
r.get('/passkeys', wrap(async (req, res) => {
  const u = staffOnly(req);
  res.json({
    passkeys: await db.prepare('SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY id').all(u.id),
    remembered: (await db.prepare('SELECT COUNT(*) n FROM trusted_devices WHERE user_id = ? AND expires_at > ?').get(u.id, now())).n,
    this_device_remembered: await A.isTrustedDevice(req, u.id),
  });
}));
r.delete('/passkeys/:id', wrap(async (req, res) => {
  const u = staffOnly(req); if (!req.session.mfa_ok) throw forbidden('Finish signing in first');
  const pk = await db.prepare('SELECT * FROM passkeys WHERE id = ? AND user_id = ?').get(Number(req.params.id), u.id);
  if (!pk) throw new HttpError(404, 'Not found');
  const left = (await db.prepare('SELECT COUNT(*) n FROM passkeys WHERE user_id = ?').get(u.id)).n - 1;
  if (left === 0 && !u.totp_enabled && (await getSetting('security')).require_mfa) throw bad('This is your only second step. Add another passkey (or the authenticator app) before removing it.');
  await db.prepare('DELETE FROM passkeys WHERE id = ?').run(pk.id);
  await audit(u.id, 'Passkey removed', pk.name);
  res.json({ ok: true });
}));
r.post('/forget-devices', wrap(async (req, res) => {
  const u = staffOnly(req); if (!req.session.mfa_ok) throw forbidden('Finish signing in first');
  await A.forgetDevices(u.id); await audit(u.id, 'Remembered devices cleared', '');
  res.json({ ok: true });
}));

module.exports = { router: r, publicUser };
