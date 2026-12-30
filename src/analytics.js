// Website & app visitors: anonymous, first-party counts (no names, phones or IP addresses are stored).
// A visitor is a random number kept in the browser; the server stores only a fingerprint of it.
const crypto = require('crypto');
const { db, now } = require('./db');

const EVENTS = ['visit', 'install_click', 'installed', 'app_open', 'share'];
const SHARE = ['whatsapp', 'sms', 'email', 'copy', 'native'];
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegrambot|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|go-http|java\/|okhttp|axios|node-fetch|vercel/i;
const dayDar = (t = Date.now()) => new Date(t + 3 * 3600e3).toISOString().slice(0, 10); // Tanzania time (UTC+3)
const device = (ua) => (/iPad|Tablet|(Android(?!.*Mobile))/i.test(ua) ? 'tablet' : /iPhone|Android.*Mobile|Mobile/i.test(ua) ? 'phone' : 'computer');
const os = (ua) => (/iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Macintosh|Mac OS/i.test(ua) ? 'Mac' : /CrOS/i.test(ua) ? 'Chromebook' : /Linux/i.test(ua) ? 'Linux' : 'Other');
const PAGES = { '/': 'Home', akaunti: 'Customer account', app: 'App download page', staff: 'Staff portal' };
function page(p) {
  const s = String(p || '/').toLowerCase();
  if (s.startsWith('/staff') || s === 'staff') return 'staff';
  if (s === '/app' || s === '/pakua' || s === 'app') return 'app';
  if (s.startsWith('akaunti') || s.startsWith('/akaunti') || s.startsWith('loan') || s.startsWith('register')) return 'akaunti';
  return '/';
}
function source(src, ref, host) {
  const s = String(src || '').toLowerCase();
  if (s === 'qr') return 'QR code';
  if (s === 'app') return 'Installed app';
  let h = ''; try { h = ref ? new URL(ref).hostname.replace(/^www\./, '') : ''; } catch { h = ''; }
  if (!h || h === host) return 'Direct / typed';
  if (/whatsapp|wa\.me/.test(h)) return 'WhatsApp';
  if (/google\./.test(h)) return 'Google';
  if (/facebook|fb\.|instagram|l\.instagram/.test(h)) return 'Facebook / Instagram';
  if (/t\.co$|twitter|x\.com/.test(h)) return 'X (Twitter)';
  if (/tiktok/.test(h)) return 'TikTok';
  if (/bing|yahoo|duckduckgo/.test(h)) return 'Other search';
  return h.slice(0, 60);
}

/** Records one event from the browser. Returns false when ignored (robots, bad input). */
async function track(req) {
  const ua = String(req.get('user-agent') || '');
  if (!ua || BOT.test(ua)) return false;
  const b = req.body || {};
  const ev = EVENTS.includes(b.event) ? b.event : null;
  const vid = /^[A-Za-z0-9_-]{12,64}$/.test(String(b.vid || '')) ? String(b.vid) : null;
  if (!ev || !vid) return false;
  const vh = crypto.createHash('sha256').update(vid + '|' + (process.env.SECRET_KEY || 'kw')).digest('hex').slice(0, 20);
  const channel = ev === 'share' && SHARE.includes(b.channel) ? b.channel : null;
  if (ev === 'share' && !channel) return false;
  const t = now();
  await db.prepare('INSERT INTO site_events (day, ts, event, page, visitor, device, os, source, channel, standalone) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(dayDar(t), t, ev, page(b.page), vh, device(ua), os(ua), source(b.src, b.ref, req.hostname), channel, b.standalone ? 1 : 0);
  return true;
}

/** The report for the last `days` days (Tanzania time). */
async function report(days) {
  const n = [7, 30, 90, 365].includes(Number(days)) ? Number(days) : 30;
  const to = dayDar(), from = dayDar(Date.now() - (n - 1) * 864e5), today = to;
  const q = (sql, ...a) => db.prepare(sql).get(...a), all = (sql, ...a) => db.prepare(sql).all(...a);
  const site = "page != 'staff'";
  const visits = await q(`SELECT COUNT(*) v, COUNT(DISTINCT visitor) u FROM site_events WHERE event = 'visit' AND ${site} AND day BETWEEN ? AND ?`, from, to);
  const todayV = await q(`SELECT COUNT(*) v, COUNT(DISTINCT visitor) u FROM site_events WHERE event = 'visit' AND ${site} AND day = ?`, today);
  const newV = await q(`SELECT COUNT(*) n FROM (SELECT visitor, MIN(day) d FROM site_events WHERE event = 'visit' AND ${site} GROUP BY visitor) WHERE d BETWEEN ? AND ?`, from, to);
  const clicks = await q("SELECT COUNT(*) v, COUNT(DISTINCT visitor) u FROM site_events WHERE event = 'install_click' AND day BETWEEN ? AND ?", from, to);
  // of the people who tapped "Install app" in this period, how many have installed (or opened the installed app)
  const clickedThenInstalled = await q("SELECT COUNT(DISTINCT c.visitor) n FROM site_events c WHERE c.event = 'install_click' AND c.day BETWEEN ? AND ? AND EXISTS (SELECT 1 FROM site_events i WHERE i.visitor = c.visitor AND i.event IN ('installed','app_open'))", from, to);
  // an install = a device that confirmed installing (Android, computers) or opened the installed app (also iPhone, which gives no install signal)
  const firstInstall = `SELECT visitor, MIN(day) d FROM site_events WHERE event IN ('installed','app_open') GROUP BY visitor`;
  const installs = await q(`SELECT COUNT(*) n FROM (${firstInstall}) WHERE d BETWEEN ? AND ?`, from, to);
  const installsAll = await q(`SELECT COUNT(*) n FROM (${firstInstall})`);
  const appUsers = await q("SELECT COUNT(DISTINCT visitor) n, COUNT(*) opens FROM site_events WHERE event = 'app_open' AND day BETWEEN ? AND ?", from, to);
  const appPage = await q("SELECT COUNT(*) v, COUNT(DISTINCT visitor) u FROM site_events WHERE event = 'visit' AND page = 'app' AND day BETWEEN ? AND ?", from, to);
  const staffV = await q("SELECT COUNT(*) v, COUNT(DISTINCT visitor) u FROM site_events WHERE event = 'visit' AND page = 'staff' AND day BETWEEN ? AND ?", from, to);
  const apps = await q("SELECT COUNT(*) n FROM leads WHERE source = 'Website application' AND created_at >= ?", Date.parse(from + 'T00:00:00+03:00'));
  const byDay = await all(`SELECT day, COUNT(DISTINCT CASE WHEN event = 'visit' AND ${site} THEN visitor END) visitors, SUM(CASE WHEN event = 'visit' AND ${site} THEN 1 ELSE 0 END) visits FROM site_events WHERE day BETWEEN ? AND ? GROUP BY day`, from, to);
  const instDay = await all(`SELECT d day, COUNT(*) n FROM (${firstInstall}) WHERE d BETWEEN ? AND ? GROUP BY d`, from, to);
  const series = []; const map = Object.fromEntries(byDay.map((r) => [r.day, r])), imap = Object.fromEntries(instDay.map((r) => [r.day, r.n]));
  for (let i = n - 1; i >= 0; i--) { const d = dayDar(Date.now() - i * 864e5); series.push({ day: d, visitors: map[d]?.visitors || 0, visits: map[d]?.visits || 0, installs: imap[d] || 0 }); }
  const group = (col, extra = '') => all(`SELECT ${col} k, COUNT(DISTINCT visitor) u, COUNT(*) v FROM site_events WHERE event = 'visit' AND ${site} ${extra} AND day BETWEEN ? AND ? GROUP BY ${col} ORDER BY u DESC LIMIT 12`, from, to);
  return {
    days: n, from, to,
    visits: visits.v, visitors: visits.u, new_visitors: newV.n, today_visits: todayV.v, today_visitors: todayV.u,
    install_clicks: clicks.v, install_clickers: clicks.u, clicked_then_installed: clickedThenInstalled.n, installs: installs.n, installs_all_time: installsAll.n, app_users: appUsers.n, app_opens: appUsers.opens,
    app_page_visits: appPage.v, app_page_visitors: appPage.u, staff_visits: staffV.v, staff_visitors: staffV.u, applications: apps.n,
    series,
    pages: (await all(`SELECT page k, COUNT(DISTINCT visitor) u, COUNT(*) v FROM site_events WHERE event = 'visit' AND day BETWEEN ? AND ? GROUP BY page ORDER BY v DESC`, from, to)).map((r) => ({ ...r, name: PAGES[r.k] || r.k })),
    devices: await group('device'), systems: await group('os'), sources: await group('source'),
    shares: await all("SELECT channel k, COUNT(*) v FROM site_events WHERE event = 'share' AND day BETWEEN ? AND ? GROUP BY channel ORDER BY v DESC", from, to),
  };
}
const prune = () => db.prepare('DELETE FROM site_events WHERE ts < ?').run(now() - 400 * 864e5); // keep about 13 months

const SCHEMA = `
CREATE TABLE IF NOT EXISTS site_events (
  id INTEGER PRIMARY KEY, day TEXT NOT NULL, ts INTEGER NOT NULL, event TEXT NOT NULL, page TEXT NOT NULL, visitor TEXT NOT NULL,
  device TEXT, os TEXT, source TEXT, channel TEXT, standalone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS site_events_day ON site_events(day, event);
CREATE INDEX IF NOT EXISTS site_events_visitor ON site_events(visitor, event);
`;
module.exports = { SCHEMA, track, report, prune, dayDar };
