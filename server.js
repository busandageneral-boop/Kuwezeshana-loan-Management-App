// KUWEZESHANA – Busanda General Company Limited
// One program: website (frontend) + API and database (backend). Start with: npm start
try { require('fs').readFileSync('.env', 'utf8').split('\n').forEach((l) => { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch { /* no .env file */ }

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const { db, ready, ensureReady, ON_VERCEL } = require('./src/db');
const A = require('./src/auth');
const { recomputeAll } = require('./src/loans');
const { HttpError, asyncRouter } = require('./src/util');

const app = asyncRouter(express());
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? true : Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
else if (ON_VERCEL) app.set('trust proxy', true);
// The database is prepared once per process (tables, defaults); requests wait for it on a cold start.
app.use(async (req, res, next) => { await ensureReady(); next(); });

const google = !!process.env.GOOGLE_CLIENT_ID;
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", ...(google ? ['https://accounts.google.com/gsi/client'] : [])],
      'style-src': ["'self'", ...(google ? ['https://accounts.google.com/gsi/style'] : [])],
      'style-src-attr': ["'unsafe-inline'"], // layout tweaks on elements only; <style> blocks and all scripts stay locked to this site
      'img-src': ["'self'", 'data:', 'blob:'],
      'connect-src': ["'self'", ...(google ? ['https://accounts.google.com/gsi/'] : [])],
      'frame-src': google ? ['https://accounts.google.com/gsi/'] : ["'none'"],
      'font-src': ["'self'"], 'object-src': ["'none'"], 'base-uri': ["'self'"], 'form-action': ["'self'"], 'frame-ancestors': ["'none'"],
      ...(process.env.NODE_ENV === 'production' ? { 'upgrade-insecure-requests': [] } : {}),
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: google ? 'same-origin-allow-popups' : 'same-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  strictTransportSecurity: process.env.NODE_ENV === 'production' ? { maxAge: 63072000, includeSubDomains: true } : false,
}));
app.use((req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()'); next(); });

app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
app.use(A.loadSession);

// Rate limits: sign-in endpoints are strict, everything else generous
const authLimiter = rateLimit({ windowMs: 15 * 60e3, limit: Number(process.env.AUTH_RATE_LIMIT || 40), standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts. Wait 15 minutes and try again.' } });
const apiLimiter = rateLimit({ windowMs: 60e3, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many requests. Slow down.' } });
app.use('/api', apiLimiter);
app.use('/api/auth', (req, res, next) => (req.method === 'GET' ? next() : authLimiter(req, res, next)));

// Only our own pages may send changes (CSRF protection)
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  const origin = req.get('Origin');
  if (origin) { try { if (new URL(origin).host !== req.get('Host')) return next(new HttpError(403, 'Request from another website refused')); } catch { return next(new HttpError(403, 'Bad origin')); } }
  next();
});
app.use('/api', A.csrfGuard);
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

app.get('/api/health', async (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Daily housekeeping: refresh balances and arrears, clear old codes and sessions.
async function housekeeping() {
  await recomputeAll();
  await db.prepare('DELETE FROM otps WHERE expires_at < ?').run(Date.now() - 864e5);
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  await require('./src/integrations').retryWebhooks(); // resend webhooks that failed
  await require('./src/analytics').prune(); // visitor counts older than ~13 months
}
// Called by Vercel Schedules (vercel.json) with "Authorization: Bearer <CRON_SECRET>".
app.get('/api/cron/daily', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get('Authorization') !== `Bearer ${secret}`) return res.status(401).json({ error: 'Unauthorized' });
  const t = Date.now(); await housekeeping();
  res.json({ ok: true, ms: Date.now() - t });
});
app.use('/mcp', require('./src/routes/mcp')); // MCP server for AI assistants (API keys)
app.use('/api/public', require('./src/routes/public'));
app.use('/api/auth', require('./src/routes/auth').router);
app.use('/api/customer', require('./src/routes/customer'));
app.use('/api/office', require('./src/routes/office'));
app.use('/api/office', require('./src/routes/business'));
app.use('/api/v1', require('./src/routes/api')); // REST API for other systems (API keys)
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Frontend
const PUB = path.join(__dirname, 'public');
// Android app (Play Store, Trusted Web Activity): proves the app and this website belong together.
// Set ANDROID_PACKAGE and ANDROID_SHA256 (the app signing key fingerprint from Play Console; several allowed, comma-separated).
app.get('/.well-known/assetlinks.json', (req, res) => {
  const fp = String(process.env.ANDROID_SHA256 || '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x));
  if (!fp.length) return res.status(404).json({ error: 'Android app not set up yet (ANDROID_SHA256)' });
  res.set('Cache-Control', 'public, max-age=3600').json([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE || 'tz.co.busanda.kuwezeshana', sha256_cert_fingerprints: fp } }]);
});
app.use(express.static(PUB, { index: false, maxAge: '1h', setHeaders: (res, p) => {
  if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
  if (p.endsWith('sw.js') || p.endsWith('.webmanifest')) { res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Service-Worker-Allowed', '/'); }
} }));
// Share page for the app: send /app (or /pakua) to anyone so they can install Kuwezeshana on their phone or computer
app.get(['/app', '/pakua'], (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(PUB, 'app.html')); });
app.get(['/staff', '/staff/*'], (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex, nofollow'); res.sendFile(path.join(PUB, 'staff.html')); });
app.get('*', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(PUB, 'index.html')); });

// Errors: friendly message, no internal details
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: `File is too large (max ${require('./src/files').MAX_MB} MB)` });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (/SQLITE_CONSTRAINT|cannot be (changed|deleted)/.test(String(err.message))) return res.status(400).json({ error: String(err.message).replace(/^.*?: /, '') });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

// On a normal server: housekeeping at start and every hour. On Vercel the daily schedule does it.
if (!ON_VERCEL) {
  ready.then(housekeeping).catch((e) => console.error(e));
  setInterval(() => housekeeping().catch((e) => console.error(e)), 3600e3).unref();
}

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) app.listen(PORT, () => console.log(`KUWEZESHANA is running on http://localhost:${PORT}  (staff portal: /staff)`));
module.exports = app;
