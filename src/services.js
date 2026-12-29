// Business actions shared by the back office, the REST API and the MCP server, so the rules are the same everywhere.
const { db, now, nextNo, pad, audit } = require('./db');
const L = require('./loans');
const { bad, str, int, today } = require('./util');
const { emit } = require('./integrations');

/** Records a repayment on an active loan and returns the receipt and new balance.
 *  `duplicateOk`: a repeated mobile-money / bank reference returns the earlier receipt instead of an error (safe retries for integrations). */
async function recordPayment({ loan, amount, channel, ref, paidOn, userId, lat, lng, via, duplicateOk }) {
  if (!loan) throw bad('Choose the loan');
  const ch = ['cash', 'mobile', 'bank'].includes(channel) ? channel : null; if (!ch) throw bad('Choose cash, mobile money or bank');
  const reference = str(ref, 60);
  if (ch !== 'cash' && !reference) throw bad('Enter the transaction reference for mobile money or bank');
  if (reference) {
    const dup = await db.prepare("SELECT p.receipt_no, p.loan_id, l.balance FROM payments p JOIN loans l ON l.id = p.loan_id WHERE p.ref = ? AND p.channel = ? AND p.status != 'reversed'").get(reference, ch);
    if (dup) { if (duplicateOk && dup.loan_id === loan.id) return { receipt_no: dup.receipt_no, balance: dup.balance, duplicate: true }; throw bad('A payment with this reference is already recorded'); }
  }
  if (!['active', 'defaulted'].includes(loan.status)) throw bad('Payments can only be recorded on active loans');
  const amt = int(amount); if (!(amt > 0 && amt <= 100_000_000)) throw bad('Enter the amount received');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(paidOn || '') && paidOn <= today() ? paidOn : today();
  const la = Number(lat), lo = Number(lng), gps = lat != null && lat !== '' && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(la === 0 && lo === 0);
  const no = 'RC-' + pad(await nextNo('receipt'));
  await db.prepare('INSERT INTO payments (receipt_no, loan_id, borrower_id, amount, channel, ref, paid_on, recorded_by, recorded_at, lat, lng) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(no, loan.id, loan.borrower_id, amt, ch, reference || null, day, userId, now(), gps ? la : null, gps ? lo : null);
  const after = await L.recompute(loan.id);
  await audit(userId, 'Recorded payment', `${no} ${loan.loan_no} TZS ${amt} ${ch}${reference ? ' ' + reference : ''}${gps ? ` at ${la.toFixed(5)},${lo.toFixed(5)}` : ''}${via ? ` (via ${via})` : ''}`);
  const b = await db.prepare('SELECT acct_no, full_name FROM borrowers WHERE id = ?').get(loan.borrower_id);
  await emit('payment.recorded', { receipt_no: no, loan_no: loan.loan_no, account_no: b?.acct_no, borrower: b?.full_name, amount: amt, channel: ch, reference: reference || null, paid_on: day, balance: after.balance, loan_status: after.status });
  return { receipt_no: no, balance: after.balance, loan_status: after.status };
}

/** Public, minimal view of a loan for webhooks and the API. */
async function loanEventData(loanId) {
  const l = await db.prepare('SELECT l.*, b.acct_no, b.full_name FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.id = ?').get(loanId);
  if (!l) return null;
  return { loan_no: l.loan_no, account_no: l.acct_no, borrower: l.full_name, product: l.product_name, principal: l.principal, interest_type: l.interest_type, installments: l.installments, frequency: l.frequency, status: l.status, balance: l.balance ?? null, source: l.source };
}
const emitLoan = async (event, loanId) => { const d = await loanEventData(loanId); if (d) await emit(event, d); };

module.exports = { recordPayment, loanEventData, emitLoan };
