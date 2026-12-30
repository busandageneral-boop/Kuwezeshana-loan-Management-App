// Back office for staff. Every route checks the person's permissions on the server.
const express = require('express');
const { db, now, getSetting, setSetting, nextNo, pad, audit, verifyAudit, PERMS, CEO_ONLY } = require('../db');
const A = require('../auth');
const L = require('../loans');
const S = require('../services');
const { upload, saveDoc, sendDoc, listDocs } = require('../files');
const { bad, forbidden, notFound, normPhone, normEmail, isEmail, digits, str, int, mask, today, wrap } = require('../util');

const r = require('../util').asyncRouter(express.Router());
r.use(A.requireStaff);
const has = (req, p) => req.perms.has('*') || req.perms.has(p);
const need = A.need;
const ME = (req) => req.user.id;

// ------------------------------------------------------------------ visibility
/** Borrowers this person may see: all (borrowers.view_all) or the ones assigned to / registered by them. */
function scope(req, alias = 'b') {
  if (has(req, 'borrowers.view_all')) return { sql: '1=1', args: [] };
  return { sql: `(${alias}.officer_id = ? OR ${alias}.created_by = ?)`, args: [ME(req), ME(req)] };
}
async function getBorrower(req, id) {
  const s = scope(req);
  const b = await db.prepare(`SELECT * FROM borrowers b WHERE b.id = ? AND ${s.sql}`).get(Number(id), ...s.args);
  if (!b) throw notFound('Borrower not found or not assigned to you');
  return b;
}
/** Cashiers and collectors may act on any borrower with a running loan (the same people the payment lookup shows them). */
async function getBorrowerOrCollect(req, id) {
  try { return await getBorrower(req, id); } catch (e) {
    if (!has(req, 'payments.record')) throw e;
    const b = await db.prepare("SELECT b.* FROM borrowers b WHERE b.id = ? AND EXISTS (SELECT 1 FROM loans WHERE borrower_id = b.id AND status IN ('active','defaulted'))").get(Number(id));
    if (!b) throw e; return b;
  }
}
const showIds = (req) => has(req, 'kyc.verify') || has(req, 'borrowers.edit');
async function cleanBorrower(req, b) {
  if (!b) return b;
  const o = { ...b };
  if (!showIds(req)) { o.nida = mask(o.nida); o.guar_nida = mask(o.guar_nida); o.tin = mask(o.tin); }
  o.officer_name = b.officer_id ? (await db.prepare('SELECT full_name FROM users WHERE id = ?').get(b.officer_id))?.full_name : null;
  return o;
}
const staffName = async (id) => (id ? (await db.prepare('SELECT full_name FROM users WHERE id = ?').get(id))?.full_name || 'Unknown' : '');

// ------------------------------------------------------------------ dashboard
r.get('/dashboard', async (req, res) => {
  const all = has(req, 'dashboard.view_all');
  const s = all ? { sql: '1=1', args: [] } : scope(req);
  const q = async (sql, ...a) => db.prepare(sql).get(...s.args, ...a);
  const month = today().slice(0, 7);
  const out = await q(`SELECT COALESCE(SUM(l.balance),0) v, COUNT(*) n FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.status IN ('active','defaulted') AND ${s.sql}`);
  const arr = await q(`SELECT COALESCE(SUM(l.arrears),0) v, COUNT(*) n FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.status IN ('active','defaulted') AND l.arrears > 0 AND ${s.sql}`);
  const par30 = await q(`SELECT COALESCE(SUM(l.balance),0) v FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.status IN ('active','defaulted') AND l.days_late > 30 AND ${s.sql}`);
  const coll = await q(`SELECT COALESCE(SUM(p.amount),0) v FROM payments p JOIN borrowers b ON b.id = p.borrower_id WHERE p.status != 'reversed' AND substr(p.paid_on,1,7) = ? AND ${s.sql}`, month);
  const disb = await q(`SELECT COALESCE(SUM(l.principal),0) v FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.disbursed_at IS NOT NULL AND strftime('%Y-%m', l.disbursed_at/1000, 'unixepoch', '+3 hours') = ? AND ${s.sql}`, month);
  const pend = await q(`SELECT COUNT(*) n FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.status = 'pending' AND ${s.sql}`);
  const nb = await q(`SELECT COUNT(*) n FROM borrowers b WHERE ${s.sql}`);
  const months = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(today() + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); months.push(d.toISOString().slice(0, 7)); }
  const series = [];
  for (const m of months) series.push({ month: m, collected: (await q(`SELECT COALESCE(SUM(p.amount),0) v FROM payments p JOIN borrowers b ON b.id = p.borrower_id WHERE p.status != 'reversed' AND substr(p.paid_on,1,7) = ? AND ${s.sql}`, m)).v });
  const late = await db.prepare(`SELECT l.id, l.loan_no, l.arrears, l.days_late, b.full_name, b.acct_no, b.phone FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.status IN ('active','defaulted') AND l.arrears > 0 AND ${s.sql} ORDER BY l.days_late DESC LIMIT 10`).all(...s.args);
  const online = has(req, 'borrowers.view_all') ? (await db.prepare("SELECT COUNT(*) n FROM customer_forms WHERE status = 'draft'").get()).n : null;
  res.json({ scope: all ? 'company' : 'mine', outstanding: out.v, active_loans: out.n, arrears: arr.v, late_loans: arr.n, par30: out.v ? Math.round((par30.v / out.v) * 1000) / 10 : 0,
    collected_month: coll.v, disbursed_month: disb.v, pending: pend.n, borrowers: nb.n, series, late, online_drafts: online });
});

// ------------------------------------------------------------------ borrowers
r.get('/borrowers', async (req, res) => {
  const s = scope(req); const q = `%${str(req.query.q, 60)}%`;
  const rows = await db.prepare(`SELECT b.*, (SELECT COALESCE(SUM(balance),0) FROM loans WHERE borrower_id = b.id AND status IN ('active','defaulted')) balance
    FROM borrowers b WHERE ${s.sql} AND (b.full_name LIKE ? OR b.acct_no LIKE ? OR b.phone LIKE ? OR b.nida LIKE ?) ORDER BY b.id DESC LIMIT 300`).all(...s.args, q, q, q, q);
  res.json(await Promise.all(rows.map((b) => cleanBorrower(req, b))));
});
r.get('/borrowers/:id', async (req, res) => {
  const b = await getBorrower(req, req.params.id);
  res.json({ borrower: await cleanBorrower(req, b), loans: await db.prepare('SELECT * FROM loans WHERE borrower_id = ? ORDER BY id DESC').all(b.id),
    payments: await db.prepare('SELECT * FROM payments WHERE borrower_id = ? ORDER BY id DESC LIMIT 100').all(b.id), documents: await listDocs('borrower', b.id),
    kyc_by: await staffName(b.kyc_verified_by) });
});
const BFIELDS = ['full_name', 'nida', 'phone', 'email', 'gender', 'dob', 'occupation', 'biz_name', 'region', 'district', 'ward', 'street', 'kin_name', 'kin_phone', 'kin_rel', 'guar_name', 'guar_phone', 'guar_nida', 'tin', 'notes'];
function borrowerInput(body) {
  const v = {}; for (const k of BFIELDS) v[k] = str(body[k], k === 'notes' ? 1000 : 120) || null;
  v.nida = digits(v.nida) || null; v.guar_nida = digits(v.guar_nida) || null; v.tin = digits(v.tin) || null;
  v.phone = normPhone(v.phone); v.kin_phone = normPhone(v.kin_phone) || null; v.guar_phone = normPhone(v.guar_phone) || null; v.email = v.email ? normEmail(v.email) : null;
  if (!v.full_name || v.full_name.split(/\s+/).length < 2) throw bad('Full name (at least two names)');
  if (!v.phone) throw bad('A valid Tanzanian phone number');
  if (v.nida && !/^\d{20}$/.test(v.nida)) throw bad('NIDA number must have 20 digits');
  if (v.email && !isEmail(v.email)) throw bad('E-mail is not valid');
  return v;
}
r.post('/borrowers', need('borrowers.create'), wrap(async (req, res) => {
  const v = borrowerInput(req.body);
  if (v.nida && await db.prepare('SELECT 1 FROM borrowers WHERE nida = ?').get(v.nida)) throw bad('A borrower with this NIDA already exists');
  if (await db.prepare('SELECT 1 FROM borrowers WHERE phone = ?').get(v.phone)) throw bad('A borrower with this phone already exists');
  const acct = 'KUW-' + pad(await nextNo('account'));
  const officer = has(req, 'borrowers.view_all') && req.body.officer_id ? Number(req.body.officer_id) : ME(req);
  const cols = Object.keys(v);
  const id = (await db.prepare(`INSERT INTO borrowers (acct_no, ${cols.join(', ')}, officer_id, source, created_by, created_at) VALUES (?, ${cols.map(() => '?').join(', ')}, ?, 'office', ?, ?)`)
    .run(acct, ...cols.map((k) => v[k]), officer, ME(req), now())).lastInsertRowid;
  await audit(ME(req), 'Registered borrower', `${acct} ${v.full_name}`);
  res.json({ id, acct_no: acct });
}));
r.put('/borrowers/:id', need('borrowers.edit'), wrap(async (req, res) => {
  const b = await getBorrower(req, req.params.id); const v = borrowerInput(req.body);
  if (v.nida !== b.nida && v.nida && await db.prepare('SELECT 1 FROM borrowers WHERE nida = ? AND id != ?').get(v.nida, b.id)) throw bad('Another borrower has this NIDA');
  if (v.phone !== b.phone && await db.prepare('SELECT 1 FROM borrowers WHERE phone = ? AND id != ?').get(v.phone, b.id)) throw bad('Another borrower has this phone');
  const cols = Object.keys(v);
  await db.prepare(`UPDATE borrowers SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => v[k]), b.id);
  if (v.nida !== b.nida) await db.prepare('UPDATE borrowers SET kyc_verified_by = NULL, kyc_verified_at = NULL WHERE id = ?').run(b.id);
  if (has(req, 'borrowers.view_all') && req.body.officer_id !== undefined) await db.prepare('UPDATE borrowers SET officer_id = ? WHERE id = ?').run(req.body.officer_id ? Number(req.body.officer_id) : null, b.id);
  if (has(req, 'borrowers.view_all') && ['active', 'inactive', 'blacklisted'].includes(req.body.status)) await db.prepare('UPDATE borrowers SET status = ? WHERE id = ?').run(req.body.status, b.id);
  await audit(ME(req), 'Edited borrower', b.acct_no);
  res.json({ ok: true });
}));
r.post('/borrowers/:id/kyc', need('kyc.verify'), wrap(async (req, res) => {
  const b = await getBorrower(req, req.params.id);
  if (!/^\d{20}$/.test(b.nida || '')) throw bad('Record a 20-digit NIDA number first');
  if (!(await listDocs('borrower', b.id)).length && !req.body.seen_original) throw bad('Upload the NIDA photo, or tick that you saw the original card');
  await db.prepare('UPDATE borrowers SET kyc_verified_by = ?, kyc_verified_at = ? WHERE id = ?').run(ME(req), now(), b.id);
  await audit(ME(req), 'Verified documents (KYC)', `${b.acct_no} ${b.full_name}${req.body.note ? ' – ' + str(req.body.note, 200) : ''}`);
  res.json({ ok: true });
}));
r.post('/borrowers/:id/documents', need('borrowers.create', 'borrowers.edit', 'kyc.verify'), upload.single('file'), wrap(async (req, res) => {
  const b = await getBorrower(req, req.params.id);
  await saveDoc(req.file, 'borrower', b.id, str(req.body.doc_type, 40) || 'other', ME(req));
  await audit(ME(req), 'Uploaded borrower document', `${b.acct_no} ${str(req.body.doc_type, 40)}`);
  res.json({ ok: true });
}));
// Cashiers and collectors find a borrower by account number or phone, seeing only what they need
r.get('/lookup', need('payments.record'), async (req, res) => {
  const q = str(req.query.q, 40); if (q.length < 3) return res.json([]);
  const ph = normPhone(q);
  const rows = await db.prepare(`SELECT id, acct_no, full_name, phone FROM borrowers WHERE acct_no = ? OR phone = ? OR acct_no LIKE ? LIMIT 10`).all(q.toUpperCase(), ph || '-', `%${q.toUpperCase()}%`);
  res.json(await Promise.all(rows.map(async (b) => ({ ...b, phone: '•••' + b.phone.slice(-3), loans: await db.prepare("SELECT id, loan_no, balance, arrears, next_due, next_amount FROM loans WHERE borrower_id = ? AND status IN ('active','defaulted')").all(b.id) }))));
});

// ------------------------------------------------------------------ loans
r.get('/loans', async (req, res) => {
  const s = scope(req); const st = str(req.query.status, 20);
  const rows = await db.prepare(`SELECT l.*, b.full_name, b.acct_no, b.kyc_verified_at FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE ${s.sql} ${st ? 'AND l.status = ?' : ''} ORDER BY l.id DESC LIMIT 400`).all(...s.args, ...(st ? [st] : []));
  res.json(rows);
});
r.get('/loans/:id', async (req, res) => {
  const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!l) throw notFound();
  const b = await getBorrower(req, l.borrower_id);
  res.json({ loan: { ...l, applied_by_name: await staffName(l.applied_by), decided_by_name: await staffName(l.decided_by), disbursed_by_name: await staffName(l.disbursed_by),
      topup_of_no: l.topup_of ? (await db.prepare('SELECT loan_no FROM loans WHERE id = ?').get(l.topup_of))?.loan_no : null,
      settlement: await db.prepare('SELECT s.*, n.loan_no by_loan_no FROM settlements s JOIN loans n ON n.id = s.by_loan_id WHERE s.loan_id = ?').get(l.id) || null,
      topup_pending: await db.prepare("SELECT id, loan_no, status FROM loans WHERE topup_of = ? AND status IN ('pending','approved')").get(l.id) || null }, borrower: await cleanBorrower(req, b),
    schedule: await db.prepare('SELECT * FROM installments WHERE loan_id = ? ORDER BY n').all(l.id), payments: await db.prepare('SELECT * FROM payments WHERE loan_id = ? ORDER BY id DESC').all(l.id),
    penalties: await db.prepare('SELECT * FROM penalties WHERE loan_id = ? ORDER BY id DESC').all(l.id),
    quote: l.status === 'pending' || l.status === 'approved' ? L.quote(l) : null });
});
r.get('/quote', async (req, res) => {
  const p = await db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.query.product_id)); if (!p) throw bad('Choose a loan type');
  res.json(L.quote({ ...p, principal: int(req.query.amount) || p.min_amount, interest_type: ['flat', 'reducing'].includes(req.query.interest_type) ? req.query.interest_type : p.interest_type }));
});
r.post('/loans', need('loans.create'), wrap(async (req, res) => {
  const b = await getBorrower(req, req.body.borrower_id);
  if (b.status !== 'active') throw bad('This borrower is not active');
  const p = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(req.body.product_id)); if (!p) throw bad('Choose a loan type');
  const amt = int(req.body.amount);
  if (!(amt >= p.min_amount && amt <= p.max_amount)) throw bad(`Amount must be between ${p.min_amount} and ${p.max_amount}`);
  const it = ['flat', 'reducing'].includes(req.body.interest_type) ? req.body.interest_type : p.interest_type;
  if (await db.prepare("SELECT 1 FROM loans WHERE borrower_id = ? AND status = 'pending'").get(b.id)) throw bad('This borrower already has an application waiting');
  if (!(await getSetting('lending')).multi_loan && await db.prepare("SELECT 1 FROM loans WHERE borrower_id = ? AND status IN ('approved','active','defaulted')").get(b.id)) throw bad('This borrower already has a loan. Only one loan at a time is allowed (Settings).');
  const no = 'LN-' + pad(await nextNo('loan'));
  const id = (await db.prepare(`INSERT INTO loans (loan_no, borrower_id, product_id, product_name, principal, rate_pct, interest_type, frequency, installments, fee_pct, penalty_pct, purpose, source, applied_by, applied_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'office', ?, ?)`).run(no, b.id, p.id, p.name, amt, p.rate_pct, it, p.frequency, p.installments, p.fee_pct, p.penalty_pct, str(req.body.purpose, 300), ME(req), now())).lastInsertRowid;
  await audit(ME(req), 'Loan application', `${no} ${b.acct_no} TZS ${amt} (${it})`);
  await S.emitLoan('loan.applied', id);
  res.json({ id, loan_no: no });
}));
r.post('/loans/:id/decide', need('loans.approve'), wrap(async (req, res) => {
  const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!l) throw notFound();
  const b = await getBorrower(req, l.borrower_id);
  if (l.status !== 'pending') throw bad('Only pending applications can be decided');
  if (l.applied_by === ME(req) && !req.user.is_ceo) throw forbidden('Another person must approve an application you created (two-person check)');
  const approve = !!req.body.approve;
  if (approve && !b.kyc_verified_at) throw bad('Verify the borrower\'s NIDA and documents first (Borrowers → Verify documents)');
  if (!approve && !str(req.body.note, 300)) throw bad('Give a reason for rejecting');
  await db.prepare('UPDATE loans SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', ME(req), now(), str(req.body.note, 300) || null, l.id);
  await audit(ME(req), approve ? 'Approved loan' : 'Rejected loan', `${l.loan_no} ${b.acct_no}${req.body.note ? ' – ' + str(req.body.note, 200) : ''}`);
  await S.emitLoan(approve ? 'loan.approved' : 'loan.rejected', l.id);
  res.json({ ok: true });
}));
r.post('/loans/:id/disburse', need('loans.disburse'), wrap(async (req, res) => {
  const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!l) throw notFound();
  await getBorrower(req, l.borrower_id);
  if (l.status !== 'approved') throw bad('Only approved loans can be paid out');
  const ch = ['cash', 'mobile', 'bank'].includes(req.body.channel) ? req.body.channel : null; if (!ch) throw bad('Choose how the money is paid out');
  const start = /^\d{4}-\d{2}-\d{2}$/.test(req.body.start || '') ? req.body.start : today();
  const rows = L.buildSchedule(l, start);
  let settled = { amount: 0 };
  await db.transaction(async () => {
    // the status check inside the transaction stops a loan being paid out twice by two clicks at once
    const u = await db.prepare("UPDATE loans SET status = 'active', disbursed_by = ?, disbursed_at = ?, disburse_channel = ?, fee_amount = ? WHERE id = ? AND status = 'approved'").run(ME(req), now(), ch, Math.round(l.principal * l.fee_pct / 100), l.id);
    if (!u.changes) throw bad('This loan has already been paid out');
    if (l.topup_of) settled = await require('./business').settleTopup(l, ME(req));
    const ins = db.prepare('INSERT INTO installments (loan_id, n, due_date, principal, interest, total) VALUES (?,?,?,?,?,?)');
    for (const x of rows) await ins.run(l.id, x.n, x.due_date, x.principal, x.interest, x.total);
    await L.recompute(l.id);
  })();
  const fee = Math.round(l.principal * l.fee_pct / 100);
  await audit(ME(req), 'Paid out loan', `${l.loan_no} TZS ${l.principal} by ${ch}, fee TZS ${fee}${settled.amount ? `, old loan cleared TZS ${settled.amount}, cash to borrower TZS ${l.principal - fee - settled.amount}` : ''}`);
  await S.emitLoan('loan.disbursed', l.id);
  res.json({ ok: true, settled: settled.amount, cash_to_borrower: l.principal - fee - settled.amount });
}));
r.post('/loans/:id/penalty', need('penalties.charge'), wrap(async (req, res) => {
  const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!l) throw notFound();
  await getBorrower(req, l.borrower_id);
  if (!['active', 'defaulted'].includes(l.status) || !l.days_late) throw bad('Penalties apply only to late loans');
  const amt = int(req.body.amount) || Math.round((l.arrears * l.penalty_pct) / 100);
  if (!(amt > 0)) throw bad('Penalty amount is zero');
  await db.prepare('INSERT INTO penalties (loan_id, amount, reason, charged_by, at) VALUES (?,?,?,?,?)').run(l.id, amt, str(req.body.reason, 200) || `Late ${l.days_late} days`, ME(req), now());
  await L.recompute(l.id);
  await audit(ME(req), 'Charged penalty', `${l.loan_no} TZS ${amt}`);
  res.json({ ok: true });
}));
r.post('/loans/:id/status', need('loans.approve'), wrap(async (req, res) => {
  const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.params.id)); if (!l) throw notFound();
  await getBorrower(req, l.borrower_id);
  const st = req.body.status;
  if (!['defaulted', 'active', 'written_off'].includes(st) || !['active', 'defaulted'].includes(l.status)) throw bad('This change is not allowed');
  if (st === 'written_off' && !req.user.is_ceo) throw forbidden('Only the CEO can write off a loan');
  if (st === 'written_off') {
    const unpaidPrincipal = (await db.prepare('SELECT COALESCE(SUM(principal),0) p FROM installments WHERE loan_id = ?').get(l.id)).p - (await L.allocations(l.id)).reduce((a, x) => a + x.principal, 0);
    await db.prepare('UPDATE loans SET status = ?, written_off_amount = ?, closed_at = ? WHERE id = ?').run(st, Math.max(0, unpaidPrincipal), now(), l.id);
  } else await db.prepare('UPDATE loans SET status = ? WHERE id = ?').run(st, l.id);
  await audit(ME(req), 'Changed loan status', `${l.loan_no} → ${st}${req.body.note ? ' – ' + str(req.body.note, 200) : ''}`);
  res.json({ ok: true });
}));

// ------------------------------------------------------------------ repayments
r.get('/payments', async (req, res) => {
  const s = scope(req);
  const mine = !has(req, 'borrowers.view_all') && has(req, 'payments.record');
  const rows = await db.prepare(`SELECT p.*, b.full_name, b.acct_no, l.loan_no FROM payments p JOIN borrowers b ON b.id = p.borrower_id JOIN loans l ON l.id = p.loan_id
    WHERE (${s.sql}${mine ? ' OR p.recorded_by = ?' : ''}) ORDER BY p.id DESC LIMIT 300`).all(...s.args, ...(mine ? [ME(req)] : []));
  res.json(await Promise.all(rows.map(async (p) => ({ ...p, recorded_by_name: await staffName(p.recorded_by) }))));
});
r.post('/payments', need('payments.record'), wrap(async (req, res) => {
  const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(Number(req.body.loan_id)); if (!l) throw bad('Choose the loan');
  const out = await S.recordPayment({ loan: l, amount: req.body.amount, channel: req.body.channel, ref: req.body.ref, paidOn: req.body.paid_on, userId: ME(req), lat: req.body.lat, lng: req.body.lng });
  res.json({ receipt_no: out.receipt_no, balance: out.balance });
}));
// Lipa Namba payments reported by customers: a cashier checks the mobile money statement, then confirms or rejects
r.get('/payment-claims', need('payments.record'), async (req, res) => {
  const st = ['pending', 'confirmed', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  res.json(await db.prepare(`SELECT c.*, b.full_name, b.acct_no, b.phone, l.loan_no, l.balance FROM payment_claims c JOIN borrowers b ON b.id = c.borrower_id JOIN loans l ON l.id = c.loan_id WHERE c.status = ? ORDER BY c.id ${st === 'pending' ? 'ASC' : 'DESC'} LIMIT 200`).all(st));
});
r.post('/payment-claims/:id', need('payments.record'), wrap(async (req, res) => {
  const c = await db.prepare('SELECT * FROM payment_claims WHERE id = ?').get(Number(req.params.id)); if (!c) throw notFound();
  if (c.status !== 'pending') throw bad('This payment has already been dealt with');
  if (req.body.confirm) {
    const l = await db.prepare('SELECT * FROM loans WHERE id = ?').get(c.loan_id);
    const amount = int(req.body.amount) || c.amount; // the cashier may correct the amount to what the statement shows
    // claim first (stops two cashiers confirming the same report), then record the repayment in the same transaction
    const out = await db.transaction(async () => {
      const u = await db.prepare("UPDATE payment_claims SET status = 'confirmed', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").run(ME(req), now(), c.id);
      if (!u.changes) throw bad('This payment has already been dealt with');
      const r = await S.recordPayment({ loan: l, amount, channel: 'mobile', ref: c.ref, paidOn: c.paid_on, userId: ME(req), via: `Lipa Namba ${c.provider}, reported by customer` });
      await db.prepare('UPDATE payment_claims SET receipt_no = ?, amount = ? WHERE id = ?').run(r.receipt_no, amount, c.id);
      return r;
    })();
    return res.json(out);
  }
  const why = str(req.body.note, 200); if (!why) throw bad('Say why (e.g. "not on the M-Pesa statement")');
  await db.prepare("UPDATE payment_claims SET status = 'rejected', decided_by = ?, decided_at = ?, note = ? WHERE id = ?").run(ME(req), now(), why, c.id);
  await audit(ME(req), 'Rejected reported payment', `${c.provider} ${c.ref} TZS ${c.amount} – ${why}`);
  res.json({ ok: true });
}));
r.post('/payments/:id/reverse-request', need('payments.record', 'payments.reverse'), wrap(async (req, res) => {
  const p = await db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(req.params.id)); if (!p) throw notFound();
  if (p.status !== 'posted') throw bad('This payment is not open for reversal');
  const why = str(req.body.reason, 300); if (!why) throw bad('Give the reason');
  await db.prepare("UPDATE payments SET status = 'reversal_requested', reversal_reason = ?, reversal_requested_by = ? WHERE id = ?").run(why, ME(req), p.id);
  await audit(ME(req), 'Requested payment reversal', `${p.receipt_no} – ${why}`);
  res.json({ ok: true });
}));
r.post('/payments/:id/reverse-decide', need('payments.reverse'), wrap(async (req, res) => {
  const p = await db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(req.params.id)); if (!p) throw notFound();
  if (p.status !== 'reversal_requested') throw bad('No reversal was requested');
  if (p.reversal_requested_by === ME(req)) throw forbidden('Another person must approve the reversal you requested (two-person check)');
  if (req.body.approve) await db.prepare("UPDATE payments SET status = 'reversed', reversed_by = ?, reversed_at = ? WHERE id = ?").run(ME(req), now(), p.id);
  else await db.prepare("UPDATE payments SET status = 'posted', reversal_reason = NULL, reversal_requested_by = NULL WHERE id = ?").run(p.id);
  await L.recompute(p.loan_id);
  await audit(ME(req), req.body.approve ? 'Reversed payment' : 'Refused payment reversal', p.receipt_no);
  res.json({ ok: true });
}));

// ------------------------------------------------------------------ online customers
r.get('/online', need('borrowers.view_all'), async (req, res) => {
  const C = require('../customers');
  const rows = await db.prepare('SELECT f.*, u.email, u.phone uphone, u.phone_verified, u.created_at signed_up FROM customer_forms f JOIN users u ON u.id = f.user_id ORDER BY f.updated_at DESC LIMIT 300').all();
  res.json(await Promise.all(rows.map(async (x) => { const f = JSON.parse(x.data); const u = await db.prepare('SELECT * FROM users WHERE id = ?').get(x.user_id);
    return { user_id: x.user_id, name: f.full_name, phone: f.phone, email: x.email, status: x.status, updated_at: x.updated_at, borrower_id: x.borrower_id,
      acct_no: x.borrower_id ? (await db.prepare('SELECT acct_no FROM borrowers WHERE id = ?').get(x.borrower_id)).acct_no : null,
      missing: x.status === 'completed' ? [] : (await C.missing(u, f, x.consent_at)).map((m) => m[1]) }; })));
});

// ------------------------------------------------------------------ files
r.get('/files/:id', async (req, res) => {
  const d = await db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id)); if (!d) throw notFound();
  if (d.owner_type === 'borrower') await getBorrower(req, d.owner_id);
  else if (d.owner_type === 'employee') { if (!has(req, 'hr.manage')) { const e = await db.prepare('SELECT user_id FROM employees WHERE id = ?').get(d.owner_id); if (e?.user_id !== ME(req)) throw notFound(); } }
  else if (!has(req, 'borrowers.view_all')) throw notFound();
  await sendDoc(res, d);
});

// ------------------------------------------------------------------ staff, approvals, invitations
async function onboardingStatus(userId) {
  const cfg = await getSetting('onboarding'), sec = await getSetting('security');
  const e = await db.prepare('SELECT * FROM employees WHERE user_id = ?').get(userId);
  if (!e) return { required: sec.require_onboarding, linked: false, complete: !sec.require_onboarding, missing: ['Employee record in Staff onboarding, linked to this login'] };
  const checks = JSON.parse(e.checks || '{}'), miss = [];
  if (!e.consent) miss.push('Signed data and fingerprint consent');
  for (const k of cfg.checks) if (!checks[k]) miss.push(CHECK_NAMES[k] || k);
  for (const k of cfg.docs) if (!await db.prepare("SELECT 1 FROM documents WHERE owner_type = 'employee' AND owner_id = ? AND doc_type = ?").get(e.id, k)) miss.push('Document: ' + (DOC_TYPES[k] || k));
  if (!['onboarding', 'active'].includes(e.status)) miss.push('Employee status is ' + e.status);
  return { required: sec.require_onboarding, linked: true, emp_no: e.emp_no, complete: !sec.require_onboarding || !miss.length, missing: miss };
}
const CHECK_NAMES = { idVerified: 'ID (NIDA / passport) verified', tinVerified: 'TIN verified', policeCleared: 'Police clearance', refsChecked: 'Two referees contacted', guarantor: 'Guarantor form', contractSigned: 'Employment contract signed', conductSigned: 'Code of conduct & confidentiality signed', fingerprint: 'Fingerprint card taken', nssfRegistered: 'NSSF registration', bankDetails: 'Salary payment details' };
const DOC_TYPES = { photo: 'Passport photo', idcopy: 'Copy of ID', contract: 'Signed contract', fingerprint: 'Fingerprint card (10 prints)', police: 'Police clearance', conduct: 'Code of conduct', cv: 'CV', certs: 'Certificates', guarantor: 'Guarantor form', tin: 'TIN certificate' };

r.get('/meta', async (req, res) => res.json({ perms: PERMS, ceo_only: CEO_ONLY, roles: (await db.prepare('SELECT * FROM roles').all()).map((x) => ({ ...x, perms: JSON.parse(x.perms) })), check_names: CHECK_NAMES, doc_types: DOC_TYPES,
  officers: await db.prepare("SELECT id, full_name, role FROM users WHERE kind = 'staff' AND status = 'active' ORDER BY full_name").all(),
  products: await db.prepare('SELECT * FROM products ORDER BY active DESC, name').all(), settings: { company: await getSetting('company'), lending: await getSetting('lending'), finance: await getSetting('finance') } }));

r.get('/staff', need('staff.manage'), async (req, res) => {
  const rows = await db.prepare("SELECT id, kind, full_name, email, phone, status, is_ceo, role, roles, extra_perms, role_requested, admin_request, totp_enabled, created_at, last_login_at FROM users WHERE kind = 'staff' ORDER BY is_ceo DESC, status, full_name").all();
  res.json(await Promise.all(rows.map(async (u) => ({ ...u, roles: A.rolesOf(u), extra_perms: JSON.parse(u.extra_perms || '[]'), perms: [...(await A.permsOf(u))], onboarding: u.is_ceo ? null : await onboardingStatus(u.id),
    last_event: await db.prepare("SELECT at, event, device FROM login_events WHERE user_id = ? AND event IN ('signin','mfa_verified') ORDER BY id DESC LIMIT 1").get(u.id) || null,
    failed_7d: (await db.prepare("SELECT COUNT(*) c FROM login_events WHERE user_id = ? AND event IN ('mfa_failed','password_failed') AND at > ?").get(u.id, now() - 7 * 864e5)).c }))));
});
r.post('/staff/:id/access', need('staff.manage'), wrap(async (req, res) => {
  const u = await db.prepare("SELECT * FROM users WHERE id = ? AND kind = 'staff'").get(Number(req.params.id)); if (!u) throw notFound();
  if (u.is_ceo) throw forbidden('The CEO account cannot be changed here');
  if (u.id === ME(req)) throw forbidden('You cannot change your own access');
  const status = req.body.status, extra = Array.isArray(req.body.extra_perms) ? req.body.extra_perms.filter((p) => PERMS.some((x) => x[0] === p)) : [];
  // one or several roles; the first is the main role (shown on payslips and lists)
  const asked = Array.isArray(req.body.roles) ? req.body.roles.map((x) => str(x, 30)) : [str(req.body.role, 30)];
  const known = new Set((await db.prepare('SELECT key FROM roles').all()).map((r) => r.key));
  const roles = [...new Set(asked.filter((k) => known.has(k)))].slice(0, 6);
  if (!roles.length) throw bad('Choose at least one role');
  const role = roles[0];
  if (!['active', 'pending', 'inactive'].includes(status)) throw bad('Choose a status');
  if (!req.user.is_ceo && extra.some((p) => CEO_ONLY.includes(p))) throw forbidden('Only the CEO can grant: ' + CEO_ONLY.join(', '));
  if (status === 'active' && u.status !== 'active') {
    const o = await onboardingStatus(u.id);
    if (!o.complete) throw bad('Cannot activate yet. Onboarding missing: ' + o.missing.join(', '));
    await db.prepare("UPDATE employees SET status = 'active' WHERE user_id = ? AND status = 'onboarding'").run(u.id);
  }
  await db.prepare('UPDATE users SET role = ?, roles = ?, status = ?, extra_perms = ? WHERE id = ?').run(role, JSON.stringify(roles.slice(1)), status, JSON.stringify(extra), u.id);
  if (status !== 'active') await A.endAllSessions(u.id);
  await audit(ME(req), 'Changed staff access', `${u.full_name}: ${roles.join(' + ')}, ${status}${extra.length ? ', extra: ' + extra.join(' ') : ''}`);
  res.json({ ok: true });
}));
r.post('/staff/:id/reset-mfa', need('staff.manage'), wrap(async (req, res) => {
  const u = await db.prepare("SELECT * FROM users WHERE id = ? AND kind = 'staff'").get(Number(req.params.id)); if (!u) throw notFound();
  if (u.id === ME(req)) throw forbidden('Ask the CEO to reset your own authenticator');
  if (u.is_ceo) throw forbidden('The CEO authenticator can only be reset on the server (see README)');
  await db.prepare('UPDATE users SET totp_secret = NULL, totp_enabled = 0, failed_logins = 0, locked_until = 0 WHERE id = ?').run(u.id);
  await A.endAllSessions(u.id);
  await audit(ME(req), 'Reset authenticator app', u.full_name);
  res.json({ ok: true });
}));
// Admin creates a staff account: the person then signs in with a code sent to that e-mail or phone
r.post('/staff/invite', need('staff.manage'), wrap(async (req, res) => {
  const name = str(req.body.full_name, 120), email = normEmail(req.body.email), phone = normPhone(req.body.phone), role = str(req.body.role, 30);
  if (name.split(/\s+/).length < 2) throw bad('Enter the full name (at least two names)');
  if (!email && !phone) throw bad('Give an e-mail or a Tanzanian mobile number');
  if (email && !isEmail(email)) throw bad('E-mail is not valid');
  if (!await db.prepare('SELECT 1 FROM roles WHERE key = ?').get(role)) throw bad('Choose a position');
  if (email && await db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw bad('This e-mail already has an account');
  if (phone && await db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw bad('This phone already has an account');
  const id = (await db.prepare("INSERT INTO users (kind, email, phone, full_name, status, role_requested, admin_request, invited_by, created_at) VALUES ('staff', ?, ?, ?, 'pending', ?, ?, ?, ?)")
    .run(email || null, phone || null, name, role, req.body.admin ? 1 : 0, ME(req), now())).lastInsertRowid;
  await audit(ME(req), 'Created staff account (invitation)', `${name} ${email || phone} – ${role}`);
  res.json({ id });
}));
r.get('/access-log', need('staff.manage'), async (req, res) => {
  res.json(await db.prepare('SELECT e.*, u.full_name FROM login_events e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.id DESC LIMIT 300').all());
});

// ------------------------------------------------------------------ website & app visitors
r.get('/reports/visitors', need('reports.view'), async (req, res) => res.json(await require('../analytics').report(req.query.days)));

// ------------------------------------------------------------------ integrations (API keys, webhooks) – CEO / settings only
const I = require('../integrations');
r.get('/integrations', need('settings.manage'), async (req, res) => {
  const base = `${req.protocol}://${req.get('host')}`;
  res.json({ base, api: `${base}/api/v1`, openapi: `${base}/api/v1/openapi.json`, mcp: `${base}/mcp`, scopes: I.SCOPES, events: I.EVENTS, keys: await I.listKeys(), webhooks: await I.listWebhooks() });
});
r.post('/integrations/keys', need('settings.manage'), wrap(async (req, res) => res.json(await I.createKey({ name: req.body.name, scopes: req.body.scopes, days: req.body.days, userId: ME(req) }))));
r.delete('/integrations/keys/:id', need('settings.manage'), wrap(async (req, res) => { await I.revokeKey(req.params.id, ME(req)); res.json({ ok: true }); }));
r.post('/integrations/webhooks', need('settings.manage'), wrap(async (req, res) => res.json(await I.addWebhook({ url: req.body.url, events: req.body.events, userId: ME(req) }))));
r.post('/integrations/webhooks/:id/test', need('settings.manage'), wrap(async (req, res) => res.json({ status: await I.testWebhook(req.params.id) })));
r.delete('/integrations/webhooks/:id', need('settings.manage'), wrap(async (req, res) => { await I.removeWebhook(req.params.id, ME(req)); res.json({ ok: true }); }));

// ------------------------------------------------------------------ staff onboarding (HR)
r.get('/employees', need('hr.manage'), async (req, res) => {
  res.json(await Promise.all((await db.prepare('SELECT * FROM employees ORDER BY id DESC').all()).map(async (e) => ({ ...e, checks: JSON.parse(e.checks || '{}'), documents: await listDocs('employee', e.id), login: e.user_id ? await db.prepare('SELECT full_name, email, phone, status FROM users WHERE id = ?').get(e.user_id) : null }))));
});
function employeeInput(body) {
  const v = { full_name: str(body.full_name, 120), id_type: ['NIDA', 'Passport'].includes(body.id_type) ? body.id_type : 'NIDA', id_number: str(body.id_number, 40).toUpperCase(), tin: digits(body.tin) || null,
    phone: normPhone(body.phone) || null, email: body.email ? normEmail(body.email) : null, position: str(body.position, 60) || null, start_date: /^\d{4}-\d{2}-\d{2}$/.test(body.start_date || '') ? body.start_date : null };
  if (v.full_name.split(/\s+/).length < 2) throw bad('Full name (at least two names)');
  if (v.id_type === 'NIDA' ? !/^\d{20}$/.test(digits(v.id_number)) : !/^[A-Z0-9]{6,12}$/.test(v.id_number)) throw bad(v.id_type === 'NIDA' ? 'NIDA number must have 20 digits' : 'Passport number is not valid');
  if (v.id_type === 'NIDA') v.id_number = digits(v.id_number);
  if (v.tin && !/^\d{9}$/.test(v.tin)) throw bad('TIN must have 9 digits');
  return v;
}
r.post('/employees', need('hr.manage'), wrap(async (req, res) => {
  const v = employeeInput(req.body);
  const no = 'EMP-' + pad(await nextNo('employee'), 4);
  const id = (await db.prepare('INSERT INTO employees (emp_no, full_name, id_type, id_number, tin, phone, email, position, start_date, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(no, v.full_name, v.id_type, v.id_number, v.tin, v.phone, v.email, v.position, v.start_date, ME(req), now())).lastInsertRowid;
  await audit(ME(req), 'Created employee record', `${no} ${v.full_name}`);
  res.json({ id, emp_no: no });
}));
r.put('/employees/:id', need('hr.manage'), wrap(async (req, res) => {
  const e = await db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(req.params.id)); if (!e) throw notFound();
  const v = employeeInput(req.body);
  const checks = {}; const old = JSON.parse(e.checks || '{}');
  for (const k of Object.keys(CHECK_NAMES)) if (req.body.checks?.[k]) checks[k] = old[k] || { at: now(), by: ME(req) };
  const consent = req.body.consent ? 1 : 0;
  let userId = req.body.user_id ? Number(req.body.user_id) : null;
  if (userId) { const u = await db.prepare("SELECT id FROM users WHERE id = ? AND kind = 'staff'").get(userId); if (!u) throw bad('Choose a staff login'); if (await db.prepare('SELECT 1 FROM employees WHERE user_id = ? AND id != ?').get(userId, e.id)) throw bad('That login is linked to another employee'); }
  const status = ['onboarding', 'active', 'suspended', 'exited'].includes(req.body.status) ? req.body.status : e.status;
  await db.prepare('UPDATE employees SET full_name=?, id_type=?, id_number=?, tin=?, phone=?, email=?, position=?, start_date=?, checks=?, consent=?, consent_at=?, user_id=?, status=? WHERE id = ?')
    .run(v.full_name, v.id_type, v.id_number, v.tin, v.phone, v.email, v.position, v.start_date, JSON.stringify(checks), consent, consent ? e.consent_at || now() : null, userId, status, e.id);
  if (status === 'exited' && e.user_id) { await db.prepare("UPDATE users SET status = 'inactive' WHERE id = ?").run(e.user_id); await A.endAllSessions(e.user_id); }
  await audit(ME(req), 'Updated employee record', `${e.emp_no} ${v.full_name} (${status})`);
  res.json({ ok: true });
}));
r.post('/employees/:id/documents', need('hr.manage'), upload.single('file'), wrap(async (req, res) => {
  const e = await db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(req.params.id)); if (!e) throw notFound();
  const type = str(req.body.doc_type, 30); if (!DOC_TYPES[type]) throw bad('Choose the document type');
  if (type === 'fingerprint' && !e.consent) throw bad('Record the employee\'s signed consent before storing fingerprints');
  await saveDoc(req.file, 'employee', e.id, type, ME(req));
  await audit(ME(req), 'Uploaded employee document', `${e.emp_no} ${DOC_TYPES[type]}`);
  res.json({ ok: true });
}));
r.get('/staff-logins', need('hr.manage', 'staff.manage'), async (req, res) => res.json(await db.prepare("SELECT id, full_name, email, phone, status FROM users WHERE kind = 'staff' AND is_ceo = 0 ORDER BY full_name").all()));

// ------------------------------------------------------------------ settings and products
r.get('/settings', need('settings.manage'), async (req, res) => res.json({ company: await getSetting('company'), security: await getSetting('security'), lending: await getSetting('lending'), onboarding: await getSetting('onboarding'), payroll: await getSetting('payroll'), finance: await getSetting('finance') }));
r.put('/settings', need('settings.manage'), wrap(async (req, res) => {
  const c = req.body.company || {}, s = req.body.security || {}, l = req.body.lending || {};
  const company = { ...(await getSetting('company')) };
  for (const k of ['name', 'project', 'address', 'help_email', 'help_hours', 'mobile_money', 'bank']) if (c[k] !== undefined) company[k] = str(c[k], 300);
  for (const k of ['help_phone', 'whatsapp']) if (c[k] !== undefined) company[k] = normPhone(c[k]) || '';
  // Lipa Namba (till / merchant numbers) for each mobile money network
  for (const k of ['lipa_mpesa', 'lipa_mixx', 'lipa_airtel', 'lipa_halopesa']) if (c[k] !== undefined) { const v = digits(c[k]).slice(0, 12); if (v && v.length < 5) throw bad('A Lipa Namba must have at least 5 digits'); company[k] = v; }
  if (c.lipa_name !== undefined) company.lipa_name = str(c.lipa_name, 80);
  const security = { ...(await getSetting('security')) };
  if (s.require_mfa !== undefined) { if (!req.user.is_ceo) throw forbidden('Only the CEO can change two-step sign-in'); security.require_mfa = !!s.require_mfa; }
  if (s.require_onboarding !== undefined) { if (!req.user.is_ceo) throw forbidden('Only the CEO can change this'); security.require_onboarding = !!s.require_onboarding; }
  for (const k of ['staff_idle_minutes', 'customer_idle_minutes']) if (s[k] !== undefined) security[k] = Math.min(120, Math.max(2, int(s[k]) || 15));
  for (const k of ['staff_hours_start', 'staff_hours_end']) if (s[k] !== undefined) security[k] = /^\d{2}:\d{2}$/.test(s[k]) ? s[k] : '';
  const lending = { ...(await getSetting('lending')) };
  if (l.multi_loan !== undefined) lending.multi_loan = !!l.multi_loan;
  if (l.min_age !== undefined) lending.min_age = Math.min(25, Math.max(18, int(l.min_age) || 18));
  if (l.topup_min_paid_pct !== undefined) lending.topup_min_paid_pct = Math.min(100, Math.max(0, int(l.topup_min_paid_pct) || 0));
  if (l.topup_waive_future_interest !== undefined) lending.topup_waive_future_interest = !!l.topup_waive_future_interest;
  const pr = req.body.payroll, fin = req.body.finance;
  if (pr) {
    if (!req.user.is_ceo) throw forbidden('Only the CEO can change payroll rates');
    const cur = { ...(await getSetting('payroll')) }, pct = (v, max) => { const n = Number(v); if (!(n >= 0 && n <= max)) throw bad('Check the payroll percentages'); return n; };
    for (const k of ['nssf_employee_pct', 'nssf_employer_pct', 'wcf_pct', 'sdl_pct']) if (pr[k] !== undefined) cur[k] = pct(pr[k], 30);
    if (pr.sdl_applies !== undefined) cur.sdl_applies = !!pr.sdl_applies;
    if (Array.isArray(pr.paye_bands)) {
      const bands = pr.paye_bands.map(([u, r], i, a) => [i === a.length - 1 ? null : int(u), pct(r, 60)]);
      for (let i = 1; i < bands.length - 1; i++) if (!(bands[i][0] > bands[i - 1][0])) throw bad('PAYE band limits must go up');
      if (bands.length < 2 || !(bands[0][0] > 0)) throw bad('Check the PAYE bands');
      cur.paye_bands = bands;
    }
    await setSetting('payroll', cur);
  }
  if (fin) {
    const cur = { ...(await getSetting('finance')) };
    if (Array.isArray(fin.expense_categories)) { const c = [...new Set(fin.expense_categories.map((x) => str(x, 60)).filter(Boolean))]; if (!c.includes('Salaries & wages')) c.unshift('Salaries & wages'); cur.expense_categories = c.slice(0, 40); }
    if (Array.isArray(fin.leave_kinds)) { const c = [...new Set(fin.leave_kinds.map((x) => str(x, 40)).filter(Boolean))]; if (!c.includes('Annual')) c.unshift('Annual'); cur.leave_kinds = c.slice(0, 20); }
    await setSetting('finance', cur);
  }
  await setSetting('company', company); await setSetting('security', security); await setSetting('lending', lending);
  await audit(ME(req), 'Changed settings', JSON.stringify({ company: Object.keys(c), security: Object.keys(s), lending: Object.keys(l), payroll: pr ? Object.keys(pr) : [], finance: fin ? Object.keys(fin) : [] }));
  res.json({ ok: true });
}));
function productInput(b) {
  const v = { name: str(b.name, 80), rate_pct: Number(b.rate_pct), interest_type: b.interest_type, frequency: b.frequency, installments: int(b.installments), fee_pct: Number(b.fee_pct) || 0, penalty_pct: Number(b.penalty_pct) || 0, min_amount: int(b.min_amount), max_amount: int(b.max_amount), active: b.active === false ? 0 : 1 };
  if (!v.name) throw bad('Name the loan type');
  if (!(v.rate_pct >= 0 && v.rate_pct <= 30)) throw bad('Interest per month must be 0–30%');
  if (!['flat', 'reducing'].includes(v.interest_type) || !['daily', 'weekly', 'monthly'].includes(v.frequency)) throw bad('Choose interest type and repayment frequency');
  if (!(v.installments >= 1 && v.installments <= 104)) throw bad('Instalments 1–104');
  if (!(v.min_amount > 0 && v.max_amount >= v.min_amount)) throw bad('Check the minimum and maximum amounts');
  return v;
}
r.post('/products', need('settings.manage'), wrap(async (req, res) => {
  const v = productInput(req.body);
  const id = (await db.prepare('INSERT INTO products (name, rate_pct, interest_type, frequency, installments, fee_pct, penalty_pct, min_amount, max_amount, active) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...Object.values(v))).lastInsertRowid;
  await audit(ME(req), 'Added loan product', `${v.name} ${v.rate_pct}% ${v.interest_type}`); res.json({ id });
}));
r.put('/products/:id', need('settings.manage'), wrap(async (req, res) => {
  const v = productInput(req.body);
  const n = (await db.prepare('UPDATE products SET name=?, rate_pct=?, interest_type=?, frequency=?, installments=?, fee_pct=?, penalty_pct=?, min_amount=?, max_amount=?, active=? WHERE id = ?').run(...Object.values(v), Number(req.params.id))).changes;
  if (!n) throw notFound();
  await audit(ME(req), 'Changed loan product', `${v.name} ${v.rate_pct}% ${v.interest_type}${v.active ? '' : ' (hidden)'}`); res.json({ ok: true });
}));

// ------------------------------------------------------------------ audit, reports, export
r.get('/audit', need('audit.view'), async (req, res) => {
  res.json({ check: await verifyAudit(), rows: await db.prepare('SELECT a.*, u.full_name FROM audit a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 500').all() });
});
r.get('/reports/collections', need('reports.view'), async (req, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : today().slice(0, 8) + '01', to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : today();
  res.json({ from, to, by_channel: await db.prepare("SELECT channel, COUNT(*) n, SUM(amount) total FROM payments WHERE status != 'reversed' AND paid_on BETWEEN ? AND ? GROUP BY channel").all(from, to),
    by_staff: await db.prepare("SELECT u.full_name, COUNT(*) n, SUM(p.amount) total FROM payments p LEFT JOIN users u ON u.id = p.recorded_by WHERE p.status != 'reversed' AND p.paid_on BETWEEN ? AND ? GROUP BY p.recorded_by ORDER BY total DESC").all(from, to) });
});
r.get('/export', need('data.export'), async (req, res) => {
  const T = { products: 'SELECT * FROM products', borrowers: 'SELECT * FROM borrowers', loans: 'SELECT * FROM loans', installments: 'SELECT * FROM installments', payments: 'SELECT * FROM payments',
    penalties: 'SELECT * FROM penalties', staff: "SELECT id, full_name, email, phone, status, is_ceo, role, extra_perms, created_at FROM users WHERE kind = 'staff'", employees: 'SELECT * FROM employees',
    settlements: 'SELECT * FROM settlements', leads: 'SELECT * FROM leads', interactions: 'SELECT * FROM interactions', visits: 'SELECT * FROM visits', expenses: 'SELECT * FROM expenses',
    payroll_runs: 'SELECT * FROM payroll_runs', payslips: 'SELECT * FROM payslips', leave_requests: 'SELECT * FROM leave_requests' };
  const out = { exported_at: new Date().toISOString(), settings: { company: await getSetting('company'), lending: await getSetting('lending') } };
  for (const [k, q] of Object.entries(T)) out[k] = await db.prepare(q).all();
  await audit(ME(req), 'Exported all data', '');
  res.setHeader('Content-Disposition', `attachment; filename="kuwezeshana-export-${today()}.json"`);
  res.json(out);
});

module.exports = r;
module.exports.onboardingStatus = onboardingStatus;
module.exports.scope = scope;
module.exports.getBorrower = getBorrower;
module.exports.getBorrowerOrCollect = getBorrowerOrCollect;
