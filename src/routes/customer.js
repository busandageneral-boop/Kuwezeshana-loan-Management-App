// Customer portal: registration form, documents, automatic account, loan applications, balance.
const express = require('express');
const { db, now, getSetting, nextNo, pad, audit } = require('../db');
const A = require('../auth');
const { sendCode } = require('../notify');
const C = require('../customers');
const { upload, saveDoc, sendDoc, listDocs } = require('../files');
const { bad, notFound, normPhone, int, str, wrap, today } = require('../util');

const r = require('../util').asyncRouter(express.Router());
r.use(A.requireCustomer);
const SHOW_CODES = process.env.NODE_ENV !== 'production' && process.env.DEV_SHOW_CODES === '1';
const me = async (req) => db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
const borrowerOf = async (uid) => db.prepare('SELECT * FROM borrowers WHERE user_id = ?').get(uid);

async function state(req) {
  const u = await me(req);
  const row = await db.prepare('SELECT * FROM customer_forms WHERE user_id = ?').get(u.id);
  const form = row ? JSON.parse(row.data) : { full_name: u.full_name || '', phone: u.phone || '' };
  const b = await borrowerOf(u.id);
  const out = { form, consent_at: row?.consent_at || null, status: row?.status || 'draft', phone_verified: !!u.phone_verified, verified_phone: u.phone_verified ? u.phone : null, email: u.email };
  if (!b) {
    out.missing = await C.missing(u, form, row?.consent_at);
    out.documents = (await listDocs('customer', u.id)).map((d) => ({ id: d.id, doc_type: d.doc_type }));
    out.required_docs = ((await getSetting('lending')).customer_docs || []).map((k) => ({ key: k, name: C.DOC_NAMES[k] || [k, k] }));
    return out;
  }
  const loans = await db.prepare('SELECT id, loan_no, product_name, principal, status, applied_at, balance, arrears, days_late, next_due, next_amount, total_due, paid, purpose, decision_note FROM loans WHERE borrower_id = ? ORDER BY id DESC').all(b.id);
  out.account = { acct_no: b.acct_no, full_name: b.full_name, phone: b.phone, status: b.status, kyc_verified: !!b.kyc_verified_at };
  out.loans = loans;
  out.payments = await db.prepare("SELECT receipt_no, amount, channel, paid_on, status, loan_id FROM payments WHERE borrower_id = ? ORDER BY id DESC LIMIT 50").all(b.id);
  out.claims = await db.prepare('SELECT c.id, c.amount, c.provider, c.ref, c.paid_on, c.status, c.note, c.receipt_no, c.created_at, l.loan_no FROM payment_claims c JOIN loans l ON l.id = c.loan_id WHERE c.borrower_id = ? ORDER BY c.id DESC LIMIT 20').all(b.id);
  out.lipa = require('./public').lipaOf(await getSetting('company'));
  return out;
}

r.get('/me', async (req, res) => res.json(await state(req)));

r.put('/form', wrap(async (req, res) => {
  const u = await me(req);
  if (await borrowerOf(u.id)) throw bad('Your account is already open; contact the office to change your details');
  const f = C.cleanForm(req.body.form);
  const consent = req.body.consent ? ((await db.prepare('SELECT consent_at FROM customer_forms WHERE user_id = ?').get(u.id))?.consent_at || now()) : null;
  await db.prepare(`INSERT INTO customer_forms (user_id, data, consent_at, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, consent_at = excluded.consent_at, updated_at = excluded.updated_at`).run(u.id, JSON.stringify(f), consent, now());
  if (f.full_name) await db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(f.full_name, u.id);
  res.json(await state(req));
}));

r.post('/documents', upload.single('file'), wrap(async (req, res) => {
  const u = await me(req);
  if (await borrowerOf(u.id)) throw bad('Your account is already open; bring new documents to the office');
  const type = String(req.body.doc_type || '');
  if (!((await getSetting('lending')).customer_docs || []).includes(type) && !C.DOC_NAMES[type]) throw bad('Unknown document type');
  await saveDoc(req.file, 'customer', u.id, type, u.id);
  res.json(await state(req));
}));

r.get('/documents/:id', async (req, res) => {
  const u = await me(req), b = await borrowerOf(u.id);
  const d = await db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d || !((d.owner_type === 'customer' && d.owner_id === u.id) || (b && d.owner_type === 'borrower' && d.owner_id === b.id))) throw notFound();
  await sendDoc(res, d);
});

// Customers who signed up with e-mail or Google verify their phone by SMS code
r.post('/phone/code', wrap(async (req, res) => {
  const p = normPhone(req.body.phone); if (!p) throw bad('Enter a valid Tanzanian mobile number');
  const other = await db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(p, req.user.id);
  if (other) throw bad('This phone number is already used by another account');
  const code = await A.issueOtp('sms', p, 'verify_phone', { user_id: req.user.id });
  await sendCode('sms', p, code, 'verify_phone');
  res.json({ ok: true, ...(SHOW_CODES ? { dev_code: code } : {}) });
}));
r.post('/phone/verify', wrap(async (req, res) => {
  const p = normPhone(req.body.phone); if (!p) throw bad('Enter a valid Tanzanian mobile number');
  const m = await A.checkOtp(p, 'verify_phone', req.body.code);
  if (m.user_id !== req.user.id) throw bad('This code was not sent for your account');
  await db.prepare('UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?').run(p, req.user.id);
  res.json(await state(req));
}));

// Automatic account opening once every requirement is met
r.post('/complete', wrap(async (req, res) => {
  const b = await C.complete(await me(req));
  res.json({ ok: true, acct_no: b.acct_no, ...(await state(req)) });
}));

// Online loan application – staff still verify documents and approve
r.post('/loans', wrap(async (req, res) => {
  const b = await borrowerOf(req.user.id);
  if (!b) throw bad('Complete your registration first');
  if (b.status !== 'active') throw bad('Your account is not active. Contact customer service.');
  const p = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(req.body.product_id));
  if (!p) throw bad('Choose a loan type');
  const amt = int(req.body.amount);
  if (!(amt >= p.min_amount && amt <= p.max_amount)) throw bad(`Amount must be between TZS ${p.min_amount.toLocaleString()} and TZS ${p.max_amount.toLocaleString()}`);
  if (await db.prepare("SELECT 1 FROM loans WHERE borrower_id = ? AND status = 'pending'").get(b.id)) throw bad('You already have an application waiting for a decision');
  if (!(await getSetting('lending')).multi_loan && await db.prepare("SELECT 1 FROM loans WHERE borrower_id = ? AND status IN ('approved','active','defaulted')").get(b.id)) throw bad('You already have an active loan. Ask the office about a top-up.');
  const no = 'LN-' + pad(await nextNo('loan'));
  const newLoan = await db.prepare(`INSERT INTO loans (loan_no, borrower_id, product_id, product_name, principal, rate_pct, interest_type, frequency, installments, fee_pct, penalty_pct, purpose, source, applied_by, applied_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'online', ?, ?)`).run(no, b.id, p.id, p.name, amt, p.rate_pct, p.interest_type, p.frequency, p.installments, p.fee_pct, p.penalty_pct, str(req.body.purpose, 300), req.user.id, now());
  await audit(req.user.id, 'Customer applied online', `${no} ${b.acct_no} TZS ${amt}`);
  await require('../services').emitLoan('loan.applied', newLoan.lastInsertRowid);
  res.json(await state(req));
}));

// "I have paid with Lipa Namba": the customer gives the transaction ID; a cashier confirms it against the statement
r.post('/payment-claims', wrap(async (req, res) => {
  const b = await borrowerOf(req.user.id); if (!b) throw bad('Complete your registration first');
  const l = await db.prepare("SELECT * FROM loans WHERE id = ? AND borrower_id = ? AND status IN ('active','defaulted')").get(Number(req.body.loan_id), b.id);
  if (!l) throw bad('Choose your active loan');
  const lipa = require('./public').lipaOf(await getSetting('company'));
  const prov = lipa.find((x) => x.key === req.body.provider); if (!prov) throw bad('Choose the network you paid with');
  const amount = int(req.body.amount); if (!(amount >= 100 && amount <= 100_000_000)) throw bad('Enter the amount you paid');
  const ref = str(req.body.ref, 40).toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9.-]{6,30}$/.test(ref)) throw bad('Enter the transaction ID from the payment SMS (letters and numbers, e.g. QHX12ABC34)');
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(req.body.paid_on || '') && req.body.paid_on <= today() ? req.body.paid_on : today();
  if (await db.prepare("SELECT 1 FROM payments WHERE ref = ? AND status != 'reversed'").get(ref)) throw bad('This transaction is already recorded on your account');
  if (await db.prepare("SELECT 1 FROM payment_claims WHERE ref = ? AND status != 'rejected'").get(ref)) throw bad('You have already reported this transaction. It is waiting to be confirmed.');
  if ((await db.prepare("SELECT COUNT(*) n FROM payment_claims WHERE borrower_id = ? AND status = 'pending'").get(b.id)).n >= 5) throw bad('You have 5 payments waiting to be confirmed. Please wait for them first.');
  const id = (await db.prepare('INSERT INTO payment_claims (loan_id, borrower_id, amount, provider, ref, paid_on, payer_phone, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(l.id, b.id, amount, prov.provider, ref, paidOn, normPhone(req.body.payer_phone) || b.phone, now())).lastInsertRowid;
  await audit(req.user.id, 'Customer reported a Lipa Namba payment', `${l.loan_no} ${prov.provider} ${ref} TZS ${amount}`);
  await require('../integrations').emit('payment.reported', { loan_no: l.loan_no, account_no: b.acct_no, borrower: b.full_name, amount, provider: prov.provider, reference: ref, paid_on: paidOn });
  res.json({ id, ...(await state(req)) });
}));

r.get('/loans/:id', async (req, res) => {
  const b = await borrowerOf(req.user.id); if (!b) throw notFound();
  const L = await db.prepare('SELECT * FROM loans WHERE id = ? AND borrower_id = ?').get(Number(req.params.id), b.id); if (!L) throw notFound();
  res.json({ loan: L, schedule: await db.prepare('SELECT n, due_date, total, paid FROM installments WHERE loan_id = ? ORDER BY n').all(L.id), payments: await db.prepare("SELECT receipt_no, amount, channel, paid_on, status FROM payments WHERE loan_id = ? ORDER BY id DESC").all(L.id) });
});

module.exports = r;
