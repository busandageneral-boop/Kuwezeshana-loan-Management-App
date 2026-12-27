// Run on the server if the CEO loses the phone used for the passkey / authenticator: npm run reset-ceo-mfa
const fs = require('fs'), path = require('path');
try { fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').forEach((l) => { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch { /* no .env */ }
const { db, ready, audit } = require('../src/db');
(async () => {
  await ready;
const n = (await db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL, failed_logins = 0, locked_until = 0 WHERE is_ceo = 1').run()).changes;
await db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE is_ceo = 1)').run();
await db.prepare('DELETE FROM passkeys WHERE user_id IN (SELECT id FROM users WHERE is_ceo = 1)').run();
await db.prepare('DELETE FROM trusted_devices WHERE user_id IN (SELECT id FROM users WHERE is_ceo = 1)').run();
if (n) await audit(null, 'CEO authenticator reset on the server', '');
console.log(n ? 'Done. The CEO sets up a passkey (or the authenticator) again at the next sign-in.' : 'No CEO account found.');
})().catch((e) => { console.error(e.message); process.exit(1); });
