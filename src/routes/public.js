// Public information for the home page: company details, loan types and the calculator.
const express = require('express');
const { db, getSetting, now, audit } = require('../db');
const rateLimit = require('express-rate-limit');
const L = require('../loans');
const { bad, int, str, normPhone, normEmail, isEmail } = require('../util');

const r = require('../util').asyncRouter(express.Router());
const LIPA = [['lipa_mpesa', 'M-Pesa'], ['lipa_mixx', 'Mixx by Yas'], ['lipa_airtel', 'Airtel Money'], ['lipa_halopesa', 'HaloPesa']];
/** The Lipa Namba numbers the company has set, e.g. [{ provider: 'M-Pesa', number: '123456', name: 'BUSANDA GENERAL' }] */
const lipaOf = (c) => LIPA.filter(([k]) => c[k]).map(([k, provider]) => ({ key: k.slice(5), provider, number: c[k], name: c.lipa_name || c.name || '' }));
r.get('/info', async (req, res) => {
  const c = await getSetting('company');
  res.json({ company: { name: c.name, project: c.project, address: c.address, help_phone: c.help_phone, whatsapp: c.whatsapp, help_email: c.help_email, help_hours: c.help_hours, mobile_money: c.mobile_money, bank: c.bank, lipa: lipaOf(c) },
    products: await db.prepare('SELECT id, name, rate_pct, interest_type, frequency, installments, fee_pct, min_amount, max_amount FROM products WHERE active = 1 ORDER BY id').all() });
});
r.get('/quote', async (req, res) => {
  const p = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(req.query.product_id));
  if (!p) throw bad('Choose a loan type');
  const asked = int(req.query.amount) || p.min_amount;
  const amt = Math.min(p.max_amount, Math.max(p.min_amount, asked));
  const n = Math.min(120, Math.max(1, int(req.query.installments) || p.installments));
  const it = ['flat', 'reducing'].includes(req.query.interest_type) ? req.query.interest_type : p.interest_type;
  const q = L.quote({ ...p, principal: amt, installments: n, interest_type: it });
  res.json({ amount: amt, outside_limits: asked !== amt, min_amount: p.min_amount, max_amount: p.max_amount, rate_pct: p.rate_pct, fee_pct: p.fee_pct, interest_type: it, per_installment: q.per_installment, total_repay: q.total_repay, total_interest: q.total_interest, fee: q.fee, received: q.received, installments: n, frequency: p.frequency });
});
// Loan application from the website form: saved as a CRM prospect for a loan officer to call,
// with an e-mail to the company and a confirmation to the applicant (when e-mail sending is set up).
const applyLimit = rateLimit({ windowMs: 60 * 60e3, limit: Number(process.env.APPLY_RATE_LIMIT || 8), standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many applications from this connection. Please call or WhatsApp us.' } });
r.post('/apply', applyLimit, async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // hidden field: only robots fill it in
  const v = { full_name: str(b.full_name, 120), phone: normPhone(b.phone), email: normEmail(b.email), location: str(b.location, 160) || null, business: str(b.business, 120) || null, amount_wanted: int(b.amount) || null };
  if (v.full_name.split(/\s+/).length < 2) throw bad('Enter your full name (at least two names)');
  if (!v.phone) throw bad('Enter a Tanzanian mobile number, e.g. 0712 345 678');
  if (!v.email || !isEmail(v.email)) throw bad('Enter your e-mail address so we can reply to you');
  const p = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(b.product_id));
  if (!p) throw bad('Choose a loan type');
  if (v.amount_wanted && (v.amount_wanted < p.min_amount || v.amount_wanted > p.max_amount)) throw bad(`Amount for ${p.name}: TZS ${p.min_amount.toLocaleString('en-US')} – ${p.max_amount.toLocaleString('en-US')}`);
  const c = await getSetting('company');
  const open = await db.prepare("SELECT id FROM leads WHERE phone = ? AND stage NOT IN ('won','lost')").get(v.phone);
  let id;
  if (open) {
    id = open.id;
    await db.prepare("UPDATE leads SET email = COALESCE(email, ?), interest = ?, amount_wanted = COALESCE(?, amount_wanted), updated_at = ? WHERE id = ?").run(v.email, p.name, v.amount_wanted, now(), id);
  } else {
    id = (await db.prepare("INSERT INTO leads (full_name, phone, email, business, location, source, interest, amount_wanted, stage, next_action, created_at, updated_at) VALUES (?,?,?,?,?, 'Website application', ?, ?, 'new', 'Call the applicant', ?, ?)")
      .run(v.full_name, v.phone, v.email, v.business, v.location, p.name, v.amount_wanted, now(), now())).lastInsertRowid;
  }
  await audit(null, 'Loan application from the website', `${v.full_name} ${v.phone} ${v.email} – ${p.name}${v.amount_wanted ? ' TZS ' + v.amount_wanted : ''}`);
  const amount = v.amount_wanted ? `TZS ${v.amount_wanted.toLocaleString('en-US')}` : '—';
  const lines = [`Jina / Name: ${v.full_name}`, `Simu / Phone: ${v.phone}`, `Barua pepe / E-mail: ${v.email}`, `Mahali / Location: ${v.location || '—'}`, `Biashara / Business: ${v.business || '—'}`, `Aina ya mkopo / Loan type: ${p.name}`, `Kiasi / Amount: ${amount}`];
  const office = c.help_email || process.env.CEO_EMAIL;
  const { sendEmail } = require('../notify');
  const sent = { office: false, applicant: false };
  try { if (office) { await sendEmail(office, `Ombi jipya la mkopo – ${v.full_name} (${p.name})`, `Ombi jipya la mkopo kutoka kwenye tovuti / New loan application from the website:\n\n${lines.join('\n')}\n\nLimehifadhiwa kwenye CRM (Follow-ups → prospects). / Saved in the CRM.`, { quiet: true }); sent.office = true; } } catch (e) { console.error('[apply] office e-mail failed:', e.message); }
  try { await sendEmail(v.email, `${c.project || 'KUWEZESHANA'}: tumepokea ombi lako la mkopo`, `Habari ${v.full_name.split(' ')[0]},\n\nTumepokea ombi lako la mkopo (${p.name}, ${amount}). Afisa wetu wa mikopo atakupigia kwa ${v.phone} hivi karibuni.\n\nWe have received your loan application. A loan officer will call you soon.\n\n${c.name || ''}${c.help_phone ? '\nSimu / Phone: ' + c.help_phone : ''}`, { quiet: true }); sent.applicant = true; } catch (e) { console.error('[apply] applicant e-mail failed:', e.message); }
  await require('../integrations').emit('application.received', { full_name: v.full_name, phone: v.phone, email: v.email, location: v.location, business: v.business, product: p.name, amount: v.amount_wanted });
  res.json({ ok: true, reference: 'WEB-' + String(id).padStart(5, '0'), email_sent: require('../notify').providerReady.email && sent.applicant });
});

// Anonymous visit / install counts from the website and the installed app
const trackLimit = rateLimit({ windowMs: 60e3, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false, message: { ok: false } });
r.post('/track', trackLimit, async (req, res) => { res.json({ ok: await require('../analytics').track(req) }); });

// QR code that opens the app download page (scan it with a phone camera)
r.get('/app-qr.svg', async (req, res) => {
  const url = `${req.protocol}://${req.get('host')}/app?src=qr`;
  const svg = await require('qrcode').toString(url, { type: 'svg', margin: 1, width: 240, color: { dark: '#0a1f38', light: '#ffffff' } });
  res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(svg);
});

module.exports = r;
module.exports.lipaOf = lipaOf;
