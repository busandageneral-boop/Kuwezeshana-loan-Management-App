// Business modules for staff: loan top-ups, CRM (prospects, follow-ups, promises to pay), GPS field visits,
// expenses, profit & loss, payroll and leave. Every route checks permissions on the server.
const express = require('express');
const { db, now, getSetting, nextNo, pad, audit } = require('../db');
const A = require('../auth');
const L = require('../loans');
const P = require('../payroll');
const office = require('./office');
const { bad, forbidden, notFound, normPhone, normEmail, isEmail, str, int, today, wrap } = require('../util');

const r = require('../util').asyncRouter(express.Router());
r.use(A.requireStaff);
const has = (req, p) => req.perms.has('*') || req.perms.has(p);
const need = A.need;
const ME = (req) => req.user.id;
const dateOk = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null);
const staffName = async (id) => (id ? (await db.prepare('SELECT full_name FROM users WHERE id = ?').get(id))?.full_name || 'Unknown' : '');
const range = (q) => { const to = dateOk(q.to) || today(); const from = dateOk(q.from) || to.slice(0, 8) + '01'; if (from > to) throw bad('The start date is after the end date'); return { from, to }; };
const tzDate = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 10); // Dar es Salaam date of a timestamp

// ================================================================== loan top-ups
async function topupCheck(req, old) {
  if (!['active', 'defaulted'].includes(old.status)) throw bad('Only a running loan can be topped up');
  if (old.status === 'defaulted' && !req.user.is_ceo) throw forbidden('Only the CEO can top up a loan in default');
  const minPct = (await getSetting('lending')).topup_min_paid_pct ?? 30;
  const paidPct = old.total_due ? Math.round((old.paid / old.total_due) * 100) : 0;
  if (paidPct < minPct && !req.user.is_ceo) throw bad(`The borrower has repaid ${paidPct}% of this loan. A top-up needs at least ${minPct}% repaid (Settings).`);
  return paidPct;
}
async function topupTerms(req, old, body) {
  const p = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(body.product_id || old.product_id));
  if (!p) throw bad('Choose a loan type');
  const amt = int(body.amount);
  if (!(amt >= p.min_amount && amt <= p.max_amount)) throw bad(`New loan amount must be between ${p.min_amount} and ${p.max_amount}`);
  const it = ['flat', 'reducing'].includes(body.interest_type) ? body.interest_type : p.interest_type;
  const po = await L.payoff(old.id, (await getSetting('lending')).topup_waive_future_interest !== false);
  const q = L.quote({ ...p, principal: amt, interest_type: it });
  const cash = amt - q.fee - po.amount;
  if (cash <= 0) throw bad(`The new amount must be more than the old balance to clear (${po.amount}) plus the fee (${q.fee})`);
  return { p, amt, it, po, q, cash };
}
r.get('/loans/:id/topup-quote', need('loans.topup'), async (req, res) => {
  const old = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!old) throw notFound();
  await office.getBorrower(req, old.borrower_id);
  const paidPct = await topupCheck(req, old);
  if (!req.query.amount) return res.json({ payoff: await L.payoff(old.id, (await getSetting('lending')).topup_waive_future_interest !== false), paid_pct: paidPct });
  const t = await topupTerms(req, old, req.query);
  res.json({ payoff: t.po, paid_pct: paidPct, quote: { ...t.q, schedule: undefined }, cash_to_borrower: t.cash });
});
r.post('/loans/:id/topup', need('loans.topup'), wrap(async (req, res) => {
  const old = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!old) throw notFound();
  const b = await office.getBorrower(req, old.borrower_id);
  if (b.status !== 'active') throw bad('This borrower is not active');
  await topupCheck(req, old);
  if (await db.prepare("SELECT 1 FROM loans WHERE borrower_id = ? AND status IN ('pending','approved')").get(b.id)) throw bad('This borrower already has an application waiting');
  const t = await topupTerms(req, old, req.body);
  const no = 'LN-' + pad(await nextNo('loan'));
  const id = (await db.prepare(`INSERT INTO loans (loan_no, borrower_id, product_id, product_name, principal, rate_pct, interest_type, frequency, installments, fee_pct, penalty_pct, purpose, source, applied_by, applied_at, topup_of)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'office', ?, ?, ?)`).run(no, b.id, t.p.id, t.p.name, t.amt, t.p.rate_pct, t.it, t.p.frequency, t.p.installments, t.p.fee_pct, t.p.penalty_pct,
    str(req.body.purpose, 300) || `Top-up of ${old.loan_no}`, ME(req), now(), old.id)).lastInsertRowid;
  await audit(ME(req), 'Top-up application', `${no} tops up ${old.loan_no} (${b.acct_no}): new TZS ${t.amt}, clears TZS ${t.po.amount}, borrower receives about TZS ${t.cash}`);
  res.json({ id, loan_no: no });
}));
/** Called by the pay-out route for a top-up loan: closes the old loan with a settlement from the new one. */
async function settleTopup(newLoan, userId) {
  const old = await db.prepare('SELECT * FROM loans WHERE id = ?').get(newLoan.topup_of);
  if (!old || !['active', 'defaulted'].includes(old.status)) return { amount: 0 };
  const po = await L.payoff(old.id, (await getSetting('lending')).topup_waive_future_interest !== false);
  const fee = Math.round((newLoan.principal * newLoan.fee_pct) / 100);
  if (po.amount >= newLoan.principal - fee) throw bad(`The old loan now needs TZS ${po.amount} to clear, which is more than this loan pays out. Reject it and create a new top-up.`);
  await db.prepare('INSERT INTO settlements (loan_id, by_loan_id, amount, waived, paid_on, by_user, at) VALUES (?,?,?,?,?,?,?)').run(old.id, newLoan.id, po.amount, po.waived, today(), userId, now());
  await L.recompute(old.id);
  await audit(userId, 'Closed loan by top-up', `${old.loan_no} cleared with TZS ${po.amount} from ${newLoan.loan_no}${po.waived ? `, future interest TZS ${po.waived} waived` : ''}`);
  return po;
}

// ================================================================== CRM: prospects (leads)
function leadScope(req, alias = 'x') {
  if (has(req, 'borrowers.view_all')) return { sql: '1=1', args: [] };
  return { sql: `(${alias}.officer_id = ? OR ${alias}.created_by = ?)`, args: [ME(req), ME(req)] };
}
async function getLead(req, id) {
  const s = leadScope(req);
  const l = await db.prepare(`SELECT * FROM leads x WHERE x.id = ? AND ${s.sql}`).get(Number(id), ...s.args);
  if (!l) throw notFound('Prospect not found or not assigned to you');
  return l;
}
const STAGES = ['new', 'contacted', 'interested', 'applied', 'won', 'lost'];
function leadInput(b) {
  const v = { full_name: str(b.full_name, 120), phone: normPhone(b.phone) || null, email: b.email ? normEmail(b.email) : null, business: str(b.business, 120) || null, location: str(b.location, 160) || null,
    source: str(b.source, 60) || null, interest: str(b.interest, 120) || null, amount_wanted: int(b.amount_wanted) || null, next_action: str(b.next_action, 200) || null, next_date: dateOk(b.next_date) };
  if (v.full_name.length < 3) throw bad('Enter the prospect\'s name');
  if (!v.phone && !v.email) throw bad('Give a phone number or e-mail so you can follow up');
  if (v.email && !isEmail(v.email)) throw bad('E-mail is not valid');
  return v;
}
r.get('/crm/leads', need('crm.use', 'borrowers.view_all'), async (req, res) => {
  const s = leadScope(req); const st = STAGES.includes(req.query.stage) ? req.query.stage : null; const q = `%${str(req.query.q, 60)}%`;
  const rows = await db.prepare(`SELECT x.*, u.full_name officer_name FROM leads x LEFT JOIN users u ON u.id = x.officer_id WHERE ${s.sql} ${st ? 'AND x.stage = ?' : "AND x.stage NOT IN ('won','lost')"}
    AND (x.full_name LIKE ? OR COALESCE(x.phone,'') LIKE ? OR COALESCE(x.business,'') LIKE ?) ORDER BY COALESCE(x.next_date, '9999') , x.id DESC LIMIT 400`).all(...s.args, ...(st ? [st] : []), q, q, q);
  const counts = Object.fromEntries((await db.prepare(`SELECT stage, COUNT(*) n FROM leads x WHERE ${s.sql} GROUP BY stage`).all(...s.args)).map((c) => [c.stage, c.n]));
  res.json({ rows, counts });
});
r.get('/crm/leads/:id', need('crm.use', 'borrowers.view_all'), async (req, res) => {
  const l = await getLead(req, req.params.id);
  res.json({ lead: { ...l, officer_name: await staffName(l.officer_id) },
    interactions: await db.prepare('SELECT i.*, u.full_name by_name FROM interactions i LEFT JOIN users u ON u.id = i.by_user WHERE i.lead_id = ? ORDER BY i.id DESC').all(l.id),
    visits: await db.prepare('SELECT v.*, u.full_name by_name FROM visits v LEFT JOIN users u ON u.id = v.by_user WHERE v.lead_id = ? ORDER BY v.id DESC').all(l.id) });
});
r.post('/crm/leads', need('crm.use'), wrap(async (req, res) => {
  const v = leadInput(req.body);
  if (v.phone && await db.prepare("SELECT 1 FROM leads WHERE phone = ? AND stage NOT IN ('won','lost')").get(v.phone)) throw bad('This phone is already an open prospect');
  const officer = has(req, 'borrowers.view_all') && req.body.officer_id ? Number(req.body.officer_id) : ME(req);
  const cols = Object.keys(v);
  const id = (await db.prepare(`INSERT INTO leads (${cols.join(', ')}, officer_id, created_by, created_at, updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?, ?, ?, ?)`).run(...cols.map((k) => v[k]), officer, ME(req), now(), now())).lastInsertRowid;
  await audit(ME(req), 'Added prospect', `${v.full_name} ${v.phone || v.email}`);
  res.json({ id });
}));
r.put('/crm/leads/:id', need('crm.use'), wrap(async (req, res) => {
  const l = await getLead(req, req.params.id); const v = leadInput(req.body);
  const stage = STAGES.includes(req.body.stage) ? req.body.stage : l.stage;
  if (stage === 'lost' && !str(req.body.lost_reason, 200) && !l.lost_reason) throw bad('Say why the prospect was lost');
  const cols = Object.keys(v);
  await db.prepare(`UPDATE leads SET ${cols.map((k) => `${k} = ?`).join(', ')}, stage = ?, lost_reason = ?, updated_at = ? WHERE id = ?`).run(...cols.map((k) => v[k]), stage, str(req.body.lost_reason, 200) || l.lost_reason, now(), l.id);
  if (has(req, 'borrowers.view_all') && req.body.officer_id !== undefined) await db.prepare('UPDATE leads SET officer_id = ? WHERE id = ?').run(req.body.officer_id ? Number(req.body.officer_id) : null, l.id);
  await audit(ME(req), 'Updated prospect', `${v.full_name} (${stage})`);
  res.json({ ok: true });
}));
r.post('/crm/leads/:id/convert', need('crm.use'), wrap(async (req, res) => {
  const l = await getLead(req, req.params.id);
  const b = await office.getBorrower(req, req.body.borrower_id);
  await db.prepare("UPDATE leads SET stage = 'won', borrower_id = ?, updated_at = ? WHERE id = ?").run(b.id, now(), l.id);
  await db.prepare('UPDATE borrowers SET lead_id = ? WHERE id = ?').run(l.id, b.id);
  await audit(ME(req), 'Prospect became a borrower', `${l.full_name} → ${b.acct_no}`);
  res.json({ ok: true });
}));

// ================================================================== CRM: interactions, promises to pay, today's follow-ups
const KINDS = ['call', 'sms', 'whatsapp', 'visit', 'meeting', 'promise', 'note'];
r.post('/crm/interactions', need('crm.use', 'payments.record'), wrap(async (req, res) => {
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : null; if (!kind) throw bad('Choose what happened (call, SMS, visit…)');
  let leadId = null, borrowerId = null, loanId = null;
  if (req.body.lead_id) { if (!has(req, 'crm.use')) throw forbidden(); leadId = (await getLead(req, req.body.lead_id)).id; }
  else if (req.body.borrower_id) {
    const b = await office.getBorrowerOrCollect(req, req.body.borrower_id); borrowerId = b.id;
    if (req.body.loan_id) { const ln = await db.prepare('SELECT id FROM loans WHERE id = ? AND borrower_id = ?').get(Number(req.body.loan_id), b.id); if (!ln) throw bad('That loan is not this borrower\'s'); loanId = ln.id; }
  } else throw bad('Choose the prospect or borrower');
  const note = str(req.body.note, 1000);
  let pd = null, pa = null;
  if (kind === 'promise') {
    if (!borrowerId) throw bad('Promises to pay are recorded on a borrower');
    pd = dateOk(req.body.promise_date); pa = int(req.body.promise_amount);
    if (!pd || pd < today()) throw bad('Enter the date the borrower promised to pay (today or later)');
    if (!(pa > 0)) throw bad('Enter the amount promised');
  } else if (!note) throw bad('Write a short note of what was said');
  const id = (await db.prepare('INSERT INTO interactions (lead_id, borrower_id, loan_id, kind, note, promise_date, promise_amount, promise_status, next_date, by_user, at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(leadId, borrowerId, loanId, kind, note || null, pd, pa, kind === 'promise' ? 'open' : null, dateOk(req.body.next_date), ME(req), now())).lastInsertRowid;
  if (leadId) {
    const l = await db.prepare('SELECT stage FROM leads WHERE id = ?').get(leadId);
    await db.prepare('UPDATE leads SET stage = ?, next_date = COALESCE(?, next_date), updated_at = ? WHERE id = ?').run(l.stage === 'new' ? 'contacted' : l.stage, dateOk(req.body.next_date), now(), leadId);
  }
  await audit(ME(req), kind === 'promise' ? 'Promise to pay' : 'Customer contact', `${kind}${pa ? ` TZS ${pa} by ${pd}` : ''} ${leadId ? 'prospect #' + leadId : 'borrower #' + borrowerId}`);
  res.json({ id });
}));
r.post('/crm/interactions/:id/promise', need('crm.use', 'payments.record'), wrap(async (req, res) => {
  const i = await db.prepare("SELECT * FROM interactions WHERE id = ? AND kind = 'promise'").get(Number(req.params.id)); if (!i) throw notFound();
  await office.getBorrowerOrCollect(req, i.borrower_id);
  if (!['kept', 'broken'].includes(req.body.status)) throw bad('Choose kept or broken');
  await db.prepare('UPDATE interactions SET promise_status = ? WHERE id = ?').run(req.body.status, i.id);
  await audit(ME(req), 'Promise to pay ' + req.body.status, `borrower #${i.borrower_id} TZS ${i.promise_amount} due ${i.promise_date}`);
  res.json({ ok: true });
}));
r.get('/borrowers/:id/contact', async (req, res) => {
  const b = await office.getBorrower(req, req.params.id);
  res.json({ interactions: await db.prepare('SELECT i.*, u.full_name by_name, l.loan_no FROM interactions i LEFT JOIN users u ON u.id = i.by_user LEFT JOIN loans l ON l.id = i.loan_id WHERE i.borrower_id = ? ORDER BY i.id DESC LIMIT 200').all(b.id),
    visits: await db.prepare('SELECT v.*, u.full_name by_name FROM visits v LEFT JOIN users u ON u.id = v.by_user WHERE v.borrower_id = ? ORDER BY v.id DESC LIMIT 100').all(b.id) });
});
r.get('/crm/today', need('crm.use', 'payments.record'), async (req, res) => {
  const t = today();
  const bs = office.scope(req, 'b'), ls = leadScope(req, 'x');
  const promises = await db.prepare(`SELECT i.id, i.promise_date, i.promise_amount, i.note, b.id borrower_id, b.full_name, b.acct_no, b.phone FROM interactions i JOIN borrowers b ON b.id = i.borrower_id
    WHERE i.kind = 'promise' AND i.promise_status = 'open' AND i.promise_date <= ? AND (${bs.sql} OR i.by_user = ?) ORDER BY i.promise_date LIMIT 100`).all(t, ...bs.args, ME(req));
  const leads = has(req, 'crm.use') ? await db.prepare(`SELECT x.id, x.full_name, x.phone, x.stage, x.next_action, x.next_date FROM leads x WHERE x.stage NOT IN ('won','lost') AND x.next_date IS NOT NULL AND x.next_date <= ? AND ${ls.sql} ORDER BY x.next_date LIMIT 100`).all(t, ...ls.args) : [];
  const since = now() - 3 * 864e5;
  const late = await db.prepare(`SELECT l.id loan_id, l.loan_no, l.arrears, l.days_late, b.id borrower_id, b.full_name, b.acct_no, b.phone,
      (SELECT MAX(at) FROM interactions WHERE borrower_id = b.id) last_contact FROM loans l JOIN borrowers b ON b.id = l.borrower_id
    WHERE l.status IN ('active','defaulted') AND l.arrears > 0 AND ${bs.sql} AND NOT EXISTS (SELECT 1 FROM interactions WHERE borrower_id = b.id AND at > ?) ORDER BY l.days_late DESC LIMIT 100`).all(...bs.args, since);
  res.json({ promises, leads, late });
});

// ================================================================== GPS field visits
const PURPOSES = ['Collection', 'Loan appraisal', 'Home verification', 'Business verification', 'Marketing', 'Follow-up', 'Other'];
r.post('/visits', need('visits.record'), wrap(async (req, res) => {
  const lat = Number(req.body.lat), lng = Number(req.body.lng), acc = Number(req.body.accuracy) || null;
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) throw bad('No GPS location. Allow location on the phone and try again.');
  const purpose = PURPOSES.includes(req.body.purpose) ? req.body.purpose : null; if (!purpose) throw bad('Choose the purpose of the visit');
  let bId = null, lId = null;
  if (req.body.borrower_id) bId = (await office.getBorrowerOrCollect(req, req.body.borrower_id)).id;
  else if (req.body.lead_id) lId = (await getLead(req, req.body.lead_id)).id;
  else throw bad('Choose the borrower or prospect you are visiting');
  if (req.body.set_home) {
    if (!bId) throw bad('A home location is saved on a borrower');
    if (!has(req, 'borrowers.edit')) throw forbidden('Only staff who can edit borrowers can save the home location');
    await office.getBorrower(req, bId); // and only for their own borrowers
  }
  const id = (await db.prepare('INSERT INTO visits (borrower_id, lead_id, purpose, note, lat, lng, accuracy, by_user, at) VALUES (?,?,?,?,?,?,?,?,?)').run(bId, lId, purpose, str(req.body.note, 1000) || null, lat, lng, acc, ME(req), now())).lastInsertRowid;
  if (bId && req.body.set_home) await db.prepare('UPDATE borrowers SET home_lat = ?, home_lng = ? WHERE id = ?').run(lat, lng, bId);
  await audit(ME(req), 'Field visit', `${purpose} ${bId ? 'borrower #' + bId : 'prospect #' + lId} at ${lat.toFixed(5)},${lng.toFixed(5)}${acc ? ` (±${Math.round(acc)} m)` : ''}${req.body.set_home ? ' – saved as home' : ''}`);
  res.json({ id, warning: acc && acc > 150 ? 'The GPS was not precise (±' + Math.round(acc) + ' m). Move to open sky for a better fix next time.' : null });
}));
r.get('/visits', need('visits.record', 'visits.view_all'), async (req, res) => {
  const { from, to } = range(req.query);
  const all = has(req, 'visits.view_all');
  const who = all && req.query.user ? Number(req.query.user) : all ? null : ME(req);
  const rows = await db.prepare(`SELECT v.*, u.full_name by_name, b.full_name borrower_name, b.acct_no, b.home_lat, b.home_lng, x.full_name lead_name FROM visits v LEFT JOIN users u ON u.id = v.by_user
    LEFT JOIN borrowers b ON b.id = v.borrower_id LEFT JOIN leads x ON x.id = v.lead_id WHERE date(v.at/1000, 'unixepoch', '+3 hours') BETWEEN ? AND ? ${who ? 'AND v.by_user = ?' : ''} ORDER BY v.id DESC LIMIT 500`).all(from, to, ...(who ? [who] : []));
  // Distance from the saved home location, to spot visits recorded somewhere else
  const dist = (a, b, c, d) => { const R = 6371e3, t = Math.PI / 180; const x = Math.sin(((c - a) * t) / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin(((d - b) * t) / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
  res.json({ from, to, purposes: PURPOSES, rows: rows.map((v) => ({ ...v, from_home_m: v.home_lat != null ? dist(v.lat, v.lng, v.home_lat, v.home_lng) : null })) });
});

// ================================================================== expenses
r.get('/expenses', need('expenses.record', 'finance.view'), async (req, res) => {
  const { from, to } = range(req.query);
  const mine = !has(req, 'finance.view');
  const rows = await db.prepare(`SELECT e.*, u.full_name recorded_by_name FROM expenses e LEFT JOIN users u ON u.id = e.recorded_by WHERE e.spent_on BETWEEN ? AND ? ${mine ? 'AND e.recorded_by = ?' : ''} ORDER BY e.spent_on DESC, e.id DESC LIMIT 1000`).all(from, to, ...(mine ? [ME(req)] : []));
  res.json({ from, to, categories: (await getSetting('finance')).expense_categories, rows });
});
r.post('/expenses', need('expenses.record'), wrap(async (req, res) => {
  const cats = (await getSetting('finance')).expense_categories;
  const category = cats.includes(req.body.category) ? req.body.category : null; if (!category) throw bad('Choose the expense category');
  if (category === 'Salaries & wages') throw bad('Salaries are recorded by Payroll automatically');
  const amount = int(req.body.amount); if (!(amount > 0 && amount <= 1_000_000_000)) throw bad('Enter the amount');
  const ch = ['cash', 'mobile', 'bank'].includes(req.body.channel) ? req.body.channel : null; if (!ch) throw bad('Choose cash, mobile money or bank');
  const ref = str(req.body.ref, 60); if (ch !== 'cash' && !ref) throw bad('Enter the transaction reference for mobile money or bank');
  const d = dateOk(req.body.spent_on) || today(); if (d > today()) throw bad('The date cannot be in the future');
  const desc = str(req.body.description, 300); if (!desc) throw bad('Describe what was paid for');
  const no = 'EX-' + pad(await nextNo('expense'));
  await db.prepare('INSERT INTO expenses (exp_no, spent_on, category, amount, channel, ref, payee, description, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(no, d, category, amount, ch, ref || null, str(req.body.payee, 120) || null, desc, ME(req), now());
  await audit(ME(req), 'Recorded expense', `${no} ${category} TZS ${amount} ${ch}${ref ? ' ' + ref : ''} – ${desc}`);
  res.json({ exp_no: no });
}));
r.post('/expenses/:id/void', need('finance.view'), wrap(async (req, res) => {
  const e = await db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(req.params.id)); if (!e) throw notFound();
  if (e.status !== 'posted') throw bad('Already void');
  if (e.source === 'payroll') throw bad('Payroll expenses cannot be voided here');
  if (e.recorded_by === ME(req) && !req.user.is_ceo) throw forbidden('Another person must void an expense you recorded (two-person check)');
  const why = str(req.body.reason, 300); if (!why) throw bad('Give the reason');
  await db.prepare("UPDATE expenses SET status = 'void', void_reason = ?, voided_by = ?, voided_at = ? WHERE id = ?").run(why, ME(req), now(), e.id);
  await audit(ME(req), 'Voided expense', `${e.exp_no} TZS ${e.amount} – ${why}`);
  res.json({ ok: true });
}));

// ================================================================== profit & loss
// alloc: L.allocationsFor() result, loaded once per request and shared by every period
async function pnl(from, to, alloc) {
  const inc = { interest: 0, penalties: 0, fees: 0 }, cash = { collected: 0, disbursed: 0, expenses: 0 };
  if (!alloc) alloc = await L.allocationsFor(null);
  for (const rows of alloc.values()) for (const a of rows) if (a.date >= from && a.date <= to) { inc.interest += a.interest; inc.penalties += a.penalty; }
  cash.collected = (await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status IN ('posted','reversal_requested') AND paid_on BETWEEN ? AND ?").get(from, to)).s;
  const disb = (await db.prepare("SELECT l.principal, l.fee_amount, l.disbursed_at, (SELECT COALESCE(SUM(amount),0) FROM settlements WHERE by_loan_id = l.id) settled FROM loans l WHERE l.disbursed_at IS NOT NULL").all())
    .filter((l) => { const d = tzDate(l.disbursed_at); return d >= from && d <= to; });
  inc.fees = disb.reduce((a, l) => a + (l.fee_amount || 0), 0);
  cash.disbursed = disb.reduce((a, l) => a + l.principal - (l.fee_amount || 0) - l.settled, 0);
  const exp = await db.prepare("SELECT category, SUM(amount) total, COUNT(*) n FROM expenses WHERE status = 'posted' AND spent_on BETWEEN ? AND ? GROUP BY category ORDER BY total DESC").all(from, to);
  const expTotal = exp.reduce((a, e) => a + e.total, 0);
  cash.expenses = expTotal;
  const wo = (await db.prepare("SELECT loan_no, written_off_amount, closed_at FROM loans WHERE status = 'written_off' AND closed_at IS NOT NULL").all()).filter((l) => { const d = tzDate(l.closed_at); return d >= from && d <= to; });
  const writeOffs = wo.reduce((a, l) => a + (l.written_off_amount || 0), 0);
  const income = inc.interest + inc.penalties + inc.fees;
  return { from, to, income: { ...inc, total: income }, expenses: { by_category: exp, total: expTotal }, write_offs: writeOffs, net: income - expTotal - writeOffs,
    cash: { ...cash, net: cash.collected - cash.disbursed - cash.expenses } };
}
r.get('/finance/pnl', need('finance.view'), async (req, res) => {
  const { from, to } = range(req.query);
  const months = [], alloc = await L.allocationsFor(null);
  for (let k = 5; k >= 0; k--) { const d = new Date(to + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); const m = d.toISOString().slice(0, 7); const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const x = await pnl(m + '-01', end, alloc); months.push({ month: m, income: x.income.total, expenses: x.expenses.total + x.write_offs, net: x.net }); }
  const port = await db.prepare("SELECT COALESCE(SUM(balance),0) bal, COUNT(*) n FROM loans WHERE status IN ('active','defaulted')").get();
  res.json({ ...(await pnl(from, to, alloc)), months, portfolio: port });
});

// ================================================================== HR: salaries, payroll
const payProfile = (e) => ({ id: e.id, emp_no: e.emp_no, full_name: e.full_name, position: e.position, status: e.status, basic_salary: e.basic_salary || 0, allowances: e.allowances || 0, pay_channel: e.pay_channel,
  bank_name: e.bank_name, bank_account: e.bank_account, nssf_no: e.nssf_no, tin: e.tin, leave_days: e.leave_days ?? 28, contract_type: e.contract_type, start_date: e.start_date });
r.get('/payroll/employees', need('payroll.manage'), async (req, res) => {
  const cfg = await getSetting('payroll');
  res.json((await db.prepare("SELECT * FROM employees WHERE status != 'exited' ORDER BY full_name").all()).map((e) => ({ ...payProfile(e), preview: P.payslip({ basic: e.basic_salary || 0, allowances: e.allowances || 0 }, cfg) })));
});
r.put('/payroll/employees/:id', need('payroll.manage'), wrap(async (req, res) => {
  const e = await db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(req.params.id)); if (!e) throw notFound();
  const basic = int(req.body.basic_salary), allow = int(req.body.allowances) || 0;
  if (!(basic >= 0 && basic <= 100_000_000)) throw bad('Enter the basic monthly salary');
  const ch = ['bank', 'mobile', 'cash'].includes(req.body.pay_channel) ? req.body.pay_channel : 'bank';
  const acct = str(req.body.bank_account, 40);
  if (ch !== 'cash' && basic > 0 && !acct) throw bad('Enter the bank account or mobile money number for salary');
  const lv = int(req.body.leave_days); const leave = req.body.leave_days === undefined || req.body.leave_days === '' || !Number.isFinite(lv) ? 28 : Math.min(60, Math.max(0, lv));
  const ct = ['permanent', 'fixed_term', 'probation', 'casual'].includes(req.body.contract_type) ? req.body.contract_type : 'permanent';
  await db.prepare('UPDATE employees SET basic_salary=?, allowances=?, pay_channel=?, bank_name=?, bank_account=?, nssf_no=?, leave_days=?, contract_type=? WHERE id = ?')
    .run(basic, allow, ch, str(req.body.bank_name, 60) || null, acct || null, str(req.body.nssf_no, 30) || null, leave, ct, e.id);
  await audit(ME(req), 'Changed salary details', `${e.emp_no} ${e.full_name}: basic TZS ${basic}, allowances TZS ${allow}`);
  res.json({ ok: true });
}));
const runOf = async (id) => { const x = await db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(Number(id)); if (!x) throw notFound(); return x; };
async function buildSlips(run) {
  await db.prepare('DELETE FROM payslips WHERE run_id = ?').run(run.id);
  const ins = db.prepare('INSERT INTO payslips (run_id, employee_id, basic, allowances, gross, nssf_ee, taxable, paye, advance, other_ded, net, nssf_er, wcf, sdl) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const cfg = await getSetting('payroll');
  for (const e of await db.prepare("SELECT * FROM employees WHERE status = 'active' AND COALESCE(basic_salary,0) > 0").all()) {
    const s = P.payslip({ basic: e.basic_salary, allowances: e.allowances || 0 }, cfg);
    await ins.run(run.id, e.id, s.basic, s.allowances, s.gross, s.nssf_ee, s.taxable, s.paye, s.advance, s.other_ded, s.net, s.nssf_er, s.wcf, s.sdl);
  }
  await saveTotals(run.id);
}
const saveTotals = async (runId) => db.prepare('UPDATE payroll_runs SET totals = ? WHERE id = ?').run(JSON.stringify(P.totals(await db.prepare('SELECT * FROM payslips WHERE run_id = ?').all(runId))), runId);
r.get('/payroll/runs', need('payroll.manage'), async (req, res) => {
  res.json(await Promise.all((await db.prepare('SELECT * FROM payroll_runs ORDER BY month DESC LIMIT 60').all()).map(async (x) => ({ ...x, totals: JSON.parse(x.totals), prepared_by_name: await staffName(x.prepared_by), approved_by_name: await staffName(x.approved_by) }))));
});
r.post('/payroll/runs', need('payroll.manage'), wrap(async (req, res) => {
  const m = /^\d{4}-\d{2}$/.test(req.body.month || '') ? req.body.month : null; if (!m) throw bad('Choose the month');
  if (await db.prepare('SELECT 1 FROM payroll_runs WHERE month = ?').get(m)) throw bad('Payroll for this month already exists');
  const id = await db.transaction(async () => { const id = (await db.prepare('INSERT INTO payroll_runs (month, prepared_by, prepared_at) VALUES (?,?,?)').run(m, ME(req), now())).lastInsertRowid; await buildSlips({ id }); return id; })();
  await audit(ME(req), 'Prepared payroll', m);
  res.json({ id });
}));
r.get('/payroll/runs/:id', need('payroll.manage'), async (req, res) => {
  const x = await runOf(req.params.id);
  res.json({ run: { ...x, totals: JSON.parse(x.totals), prepared_by_name: await staffName(x.prepared_by), approved_by_name: await staffName(x.approved_by), paid_by_name: await staffName(x.paid_by) },
    slips: await db.prepare('SELECT s.*, e.emp_no, e.full_name, e.position, e.bank_name, e.bank_account, e.pay_channel, e.nssf_no, e.tin FROM payslips s JOIN employees e ON e.id = s.employee_id WHERE s.run_id = ? ORDER BY e.full_name').all(x.id),
    rates: await getSetting('payroll') });
});
r.post('/payroll/runs/:id/refresh', need('payroll.manage'), wrap(async (req, res) => {
  const x = await runOf(req.params.id); if (x.status !== 'draft') throw bad('Only a draft can be rebuilt');
  await db.transaction(() => buildSlips(x))();
  await audit(ME(req), 'Rebuilt payroll draft', x.month); res.json({ ok: true });
}));
r.put('/payroll/runs/:id/slips/:sid', need('payroll.manage'), wrap(async (req, res) => {
  const x = await runOf(req.params.id); if (x.status !== 'draft') throw bad('Approved payroll cannot be changed');
  const s = await db.prepare('SELECT * FROM payslips WHERE id = ? AND run_id = ?').get(Number(req.params.sid), x.id); if (!s) throw notFound();
  const n = P.payslip({ basic: s.basic, allowances: req.body.allowances === undefined ? s.allowances : int(req.body.allowances) || 0, advance: int(req.body.advance) || 0, other_ded: int(req.body.other_ded) || 0 }, await getSetting('payroll'));
  if (n.allowances < 0 || n.advance < 0 || n.other_ded < 0) throw bad('Amounts cannot be negative');
  if (n.net < 0) throw bad('Deductions are more than the pay');
  await db.prepare('UPDATE payslips SET allowances=?, gross=?, nssf_ee=?, taxable=?, paye=?, advance=?, other_ded=?, net=?, nssf_er=?, wcf=?, sdl=?, note=? WHERE id = ?')
    .run(n.allowances, n.gross, n.nssf_ee, n.taxable, n.paye, n.advance, n.other_ded, n.net, n.nssf_er, n.wcf, n.sdl, str(req.body.note, 200) || null, s.id);
  await saveTotals(x.id);
  await audit(ME(req), 'Changed payslip', `${x.month} employee #${s.employee_id}: allowances ${n.allowances}, advance ${n.advance}, other ${n.other_ded}`);
  res.json({ ok: true });
}));
r.post('/payroll/runs/:id/approve', need('payroll.manage'), wrap(async (req, res) => {
  const x = await runOf(req.params.id); if (x.status !== 'draft') throw bad('Not a draft');
  if (!req.user.is_ceo) throw forbidden('Only the CEO approves payroll');
  if (!await db.prepare('SELECT 1 FROM payslips WHERE run_id = ?').get(x.id)) throw bad('There are no payslips. Add salaries to active employees, then rebuild.');
  await db.prepare("UPDATE payroll_runs SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?").run(ME(req), now(), x.id);
  await audit(ME(req), 'Approved payroll', `${x.month} net TZS ${JSON.parse(x.totals).net}`); res.json({ ok: true });
}));
r.post('/payroll/runs/:id/paid', need('payroll.manage'), wrap(async (req, res) => {
  const x = await runOf(req.params.id); if (x.status !== 'approved') throw bad('Payroll must be approved by the CEO first');
  const d = dateOk(req.body.paid_on) || today(); if (d > today()) throw bad('The date cannot be in the future');
  const t = JSON.parse(x.totals);
  await db.transaction(async () => {
    const u = await db.prepare("UPDATE payroll_runs SET status = 'paid', paid_by = ?, paid_at = ?, paid_on = ? WHERE id = ? AND status = 'approved'").run(ME(req), now(), d, x.id);
    if (!u.changes) throw bad('This payroll is already marked as paid');
    const no = 'EX-' + pad(await nextNo('expense'));
    await db.prepare("INSERT INTO expenses (exp_no, spent_on, category, amount, channel, ref, payee, description, source, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?, 'payroll', ?, ?)")
      .run(no, d, 'Salaries & wages', t.employer_cost, 'bank', 'PAYROLL-' + x.month, 'Staff, TRA, NSSF, WCF',
        `Payroll ${x.month}: gross ${t.gross}, employer NSSF ${t.nssf_er}, WCF ${t.wcf}, SDL ${t.sdl} (net to staff ${t.net}, PAYE ${t.paye})`, ME(req), now());
  })();
  await audit(ME(req), 'Payroll paid', `${x.month} on ${d}, employer cost TZS ${t.employer_cost}`); res.json({ ok: true });
}));
// Every staff member sees only their own payslips
r.get('/my/payslips', async (req, res) => {
  const e = await db.prepare('SELECT id FROM employees WHERE user_id = ?').get(ME(req)); if (!e) return res.json([]);
  res.json(await db.prepare("SELECT s.*, r.month, r.status FROM payslips s JOIN payroll_runs r ON r.id = s.run_id WHERE s.employee_id = ? AND r.status IN ('approved','paid') ORDER BY r.month DESC").all(e.id));
});

// ================================================================== HR: leave
function workDays(a, b) { let n = 0; for (let d = new Date(a + 'T00:00:00Z'); d <= new Date(b + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() !== 0) n++; return n; }
const usedAnnual = async (empId, year) => (await db.prepare("SELECT COALESCE(SUM(days),0) s FROM leave_requests WHERE employee_id = ? AND kind = 'Annual' AND status = 'approved' AND substr(start_date,1,4) = ?").get(empId, String(year))).s;
r.get('/my/leave', async (req, res) => {
  const e = await db.prepare('SELECT * FROM employees WHERE user_id = ?').get(ME(req));
  if (!e) return res.json({ linked: false, kinds: (await getSetting('finance')).leave_kinds, rows: [] });
  const y = /^\d{4}$/.test(req.query.year || '') ? req.query.year : today().slice(0, 4);
  res.json({ linked: true, year: y, kinds: (await getSetting('finance')).leave_kinds, entitled: e.leave_days ?? 28, used: await usedAnnual(e.id, y), rows: await db.prepare('SELECT * FROM leave_requests WHERE employee_id = ? ORDER BY id DESC').all(e.id) });
});
r.post('/my/leave', wrap(async (req, res) => {
  const e = await db.prepare('SELECT * FROM employees WHERE user_id = ?').get(ME(req)); if (!e) throw bad('Your login is not linked to an employee record. Ask HR.');
  const kind = (await getSetting('finance')).leave_kinds.includes(req.body.kind) ? req.body.kind : null; if (!kind) throw bad('Choose the type of leave');
  const a = dateOk(req.body.start_date), b = dateOk(req.body.end_date); if (!a || !b || b < a) throw bad('Choose the first and last day of leave');
  const days = workDays(a, b); if (days < 1 || days > 120) throw bad('Check the dates');
  if (kind === 'Annual' && await usedAnnual(e.id, a.slice(0, 4)) + days > (e.leave_days ?? 28)) throw bad(`Not enough annual leave left (${(e.leave_days ?? 28) - usedAnnual(e.id, a.slice(0, 4))} days)`);
  if (await db.prepare("SELECT 1 FROM leave_requests WHERE employee_id = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ?").get(e.id, b, a)) throw bad('You already have leave on some of these days');
  await db.prepare('INSERT INTO leave_requests (employee_id, kind, start_date, end_date, days, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)').run(e.id, kind, a, b, days, str(req.body.reason, 300) || null, ME(req), now());
  await audit(ME(req), 'Requested leave', `${e.emp_no} ${kind} ${a} – ${b} (${days} days)`); res.json({ ok: true });
}));
r.post('/my/leave/:id/cancel', wrap(async (req, res) => {
  const e = await db.prepare('SELECT id FROM employees WHERE user_id = ?').get(ME(req));
  const l = e && await db.prepare("SELECT * FROM leave_requests WHERE id = ? AND employee_id = ? AND status = 'pending'").get(Number(req.params.id), e.id); if (!l) throw notFound();
  await db.prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = ?").run(l.id); res.json({ ok: true });
}));
r.get('/leave', need('leave.approve', 'hr.manage'), async (req, res) => {
  const y = today().slice(0, 4);
  res.json(await Promise.all((await db.prepare('SELECT l.*, e.emp_no, e.full_name, e.leave_days, e.user_id FROM leave_requests l JOIN employees e ON e.id = l.employee_id ORDER BY (l.status = \'pending\') DESC, l.id DESC LIMIT 300').all())
    .map(async (l) => ({ ...l, used: await usedAnnual(l.employee_id, y), decided_by_name: await staffName(l.decided_by) }))));
});
r.post('/leave/:id/decide', need('leave.approve', 'hr.manage'), wrap(async (req, res) => {
  const l = await db.prepare('SELECT l.*, e.user_id, e.emp_no FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE l.id = ?').get(Number(req.params.id)); if (!l) throw notFound();
  if (l.status !== 'pending') throw bad('Already decided');
  if (l.user_id === ME(req)) throw forbidden('Someone else must decide your own leave');
  const ok = !!req.body.approve; if (!ok && !str(req.body.note, 200)) throw bad('Give a reason for refusing');
  await db.prepare('UPDATE leave_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(ok ? 'approved' : 'rejected', ME(req), now(), str(req.body.note, 200) || null, l.id);
  await audit(ME(req), ok ? 'Approved leave' : 'Refused leave', `${l.emp_no} ${l.kind} ${l.start_date} – ${l.end_date}`); res.json({ ok: true });
}));

module.exports = r;
module.exports.settleTopup = settleTopup;
module.exports.pnl = pnl;
