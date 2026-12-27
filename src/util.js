// Small shared helpers: validation, formatting and errors.
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const forbidden = (msg = 'You do not have permission for this') => new HttpError(403, msg);
const notFound = (msg = 'Not found') => new HttpError(404, msg);

/** Tanzanian mobile number to +255XXXXXXXXX, or '' if invalid. */
function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('0') && d.length === 10) d = '255' + d.slice(1);
  else if (d.length === 9) d = '255' + d;
  return /^255[67]\d{8}$/.test(d) ? '+' + d : '';
}
const isEmail = (e) => /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$/.test(String(e || ''));
const normEmail = (e) => String(e || '').trim().toLowerCase();
const digits = (s) => String(s || '').replace(/\D/g, '');
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const int = (v) => { const n = Math.round(Number(String(v ?? '').replace(/[, ]/g, ''))); return Number.isFinite(n) ? n : NaN; };
const mask = (v) => (v ? '•••• ' + String(v).slice(-4) : '');
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Dar es Salaam date
function ageOn(dob) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return 0;
  const b = new Date(dob + 'T00:00:00Z'), n = new Date(today() + 'T00:00:00Z');
  let a = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) a--;
  return a;
}
const device = (req) => {
  const u = String(req.headers['user-agent'] || '');
  const b = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  const o = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'device';
  return `${b} on ${o}`;
};
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
/** Express 4 does not catch errors from async handlers: this makes every handler and middleware of a router
 *  (or the app) pass a rejected promise to the error handler instead of leaving the request hanging. */
function asyncRouter(r) {
  for (const m of ['use', 'all', 'get', 'post', 'put', 'patch', 'delete']) {
    const orig = r[m].bind(r);
    r[m] = (...args) => orig(...args.map((a) => (typeof a === 'function' && a.length < 4 && !a.stack && !a.handle
      ? function asyncSafe(req, res, next) { try { const p = a(req, res, next); if (p && typeof p.then === 'function') p.catch(next); } catch (e) { next(e); } }
      : a)));
  }
  return r;
}

module.exports = { HttpError, bad, forbidden, notFound, normPhone, isEmail, normEmail, digits, str, int, mask, today, ageOn, device, wrap, asyncRouter };
