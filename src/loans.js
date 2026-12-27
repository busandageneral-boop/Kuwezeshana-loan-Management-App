// Loan engine: schedules (flat or reducing interest), balances, arrears and next payment.
const { db } = require('./db');
const { today } = require('./util');

const PER_MONTH = { daily: 365 / 12, weekly: 52 / 12, monthly: 1 };

function addPeriods(dateStr, freq, k) {
  const d = new Date(dateStr + 'T00:00:00Z');
  if (freq === 'daily') d.setUTCDate(d.getUTCDate() + k);
  else if (freq === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * k);
  else { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); }
  return d.toISOString().slice(0, 10);
}

/** Returns [{n, due_date, principal, interest, total}] for a loan starting on `start` (first payment one period later). */
function buildSchedule({ principal, rate_pct, interest_type, frequency, installments }, start) {
  const P = Math.round(principal), n = Math.max(1, Math.round(installments)), r = rate_pct / 100, ppm = PER_MONTH[frequency] || 1;
  const rows = [];
  if (interest_type === 'reducing') {
    const p = r / ppm;
    const A = p === 0 ? P / n : (P * p) / (1 - Math.pow(1 + p, -n));
    let bal = P;
    for (let k = 1; k <= n; k++) {
      const interest = Math.round(bal * p);
      let prin = k === n ? bal : Math.round(A - bal * p);
      prin = Math.min(prin, bal);
      bal -= prin;
      rows.push({ n: k, due_date: addPeriods(start, frequency, k), principal: prin, interest, total: prin + interest });
    }
  } else {
    const totalInterest = Math.round(P * r * (n / ppm));
    const pi = Math.floor(P / n), ii = Math.floor(totalInterest / n);
    for (let k = 1; k <= n; k++) {
      const prin = k === n ? P - pi * (n - 1) : pi, interest = k === n ? totalInterest - ii * (n - 1) : ii;
      rows.push({ n: k, due_date: addPeriods(start, frequency, k), principal: prin, interest, total: prin + interest });
    }
  }
  return rows;
}

/** Quote without saving: used by the calculator and the application form. */
function quote(terms) {
  const rows = buildSchedule(terms, today());
  const total = rows.reduce((a, r) => a + r.total, 0);
  const fee = Math.round(terms.principal * (terms.fee_pct || 0) / 100);
  return { per_installment: rows[0]?.total || 0, total_repay: total, total_interest: total - Math.round(terms.principal), fee, received: Math.round(terms.principal) - fee, schedule: rows };
}

/** Re-applies all posted payments: penalties first, then each instalment in order. Updates balance, arrears and status. */
async function recompute(loanId) {
  return db.transaction(() => recomputeNow(loanId))();
}
async function recomputeNow(loanId) {
  const L = await db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
  if (!L || !['active', 'paid', 'defaulted'].includes(L.status)) return L;
  const inst = await db.prepare('SELECT * FROM installments WHERE loan_id = ? ORDER BY n').all(loanId);
  const pen = (await db.prepare('SELECT COALESCE(SUM(amount),0) s FROM penalties WHERE loan_id = ?').get(loanId)).s;
  const cash = (await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE loan_id = ? AND status IN ('posted','reversal_requested')").get(loanId)).s;
  const st = await db.prepare('SELECT COALESCE(SUM(amount),0) s, COALESCE(SUM(waived),0) w FROM settlements WHERE loan_id = ?').get(loanId); // closed by a top-up loan
  const settled = st.s, paid = cash + settled;
  let left0 = paid + st.w - pen;
  let left = left0;
  const t = today();
  let arrears = 0, firstLate = null, next = null;
  const upd = db.prepare('UPDATE installments SET paid = ? WHERE id = ?');
  for (const i of inst) {
    const p = Math.max(0, Math.min(i.total, left)); left -= p; if (p !== i.paid) await upd.run(p, i.id);
    const unpaid = i.total - p;
    if (unpaid > 0) {
      if (!next) next = { due: i.due_date, amount: unpaid };
      if (i.due_date <= t) { arrears += unpaid; if (!firstLate) firstLate = i.due_date; }
    }
  }
  const total = inst.reduce((a, i) => a + i.total, 0) + pen;
  const balance = Math.max(0, total - paid - st.w);
  const penUnpaid = Math.max(0, pen - paid);
  const daysLate = firstLate ? Math.round((new Date(t) - new Date(firstLate)) / 864e5) : 0;
  let status = L.status;
  if (balance === 0) status = 'paid';
  else if (status === 'paid') status = 'active';
  const closedAt = status === 'paid' ? L.closed_at || Date.now() : null;
  await db.prepare('UPDATE loans SET total_due = ?, paid = ?, balance = ?, arrears = ?, days_late = ?, next_due = ?, next_amount = ?, status = ?, settled_amount = ?, closed_at = ? WHERE id = ?')
    .run(total, paid, balance, balance ? arrears + penUnpaid : 0, balance ? daysLate : 0, balance ? next?.due || null : null, balance ? next?.amount || 0 : 0, status, settled, closedAt, loanId);
  return await db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
}

/**
 * Replays a loan's money in date order and splits every amount received into penalty, interest and principal
 * (penalties first, then each instalment: interest before principal). Used for profit & loss.
 * Returns [{ date, kind: 'payment'|'settlement', id, amount, penalty, interest, principal }].
 */
async function allocations(loanId) {
  return (await allocationsFor([loanId])).get(loanId) || [];
}
/** The same for many loans at once, in four queries (fast on a hosted database). Returns Map(loanId → rows). */
async function allocationsFor(loanIds) {
  const out = new Map();
  if (loanIds && !loanIds.length) return out;
  const where = loanIds ? `WHERE loan_id IN (${loanIds.map(() => '?').join(',')})` : '';
  const args = loanIds || [];
  const group = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.loan_id)) m.set(r.loan_id, []); m.get(r.loan_id).push(r); } return m; };
  const inst = group(await db.prepare(`SELECT loan_id, n, interest, principal FROM installments ${where} ORDER BY loan_id, n`).all(...args));
  const pens = group(await db.prepare(`SELECT loan_id, amount FROM penalties ${where}`).all(...args));
  const pays = group(await db.prepare(`SELECT loan_id, id, amount, paid_on d, 'payment' kind FROM payments ${where ? where + ' AND' : 'WHERE'} status IN ('posted','reversal_requested')`).all(...args));
  const sets = group(await db.prepare(`SELECT loan_id, id, amount, paid_on d, 'settlement' kind FROM settlements ${where}`).all(...args));
  const ids = new Set([...pays.keys(), ...sets.keys()]);
  for (const loanId of ids) {
    const money = [...(pays.get(loanId) || []), ...(sets.get(loanId) || [])].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.id - b.id));
    let penDue = (pens.get(loanId) || []).reduce((a, p) => a + p.amount, 0);
    const left = (inst.get(loanId) || []).map((i) => ({ i: i.interest, p: i.principal }));
    const rows = [];
    for (const m of money) {
      let amt = m.amount; const row = { date: m.d, kind: m.kind, id: m.id, amount: m.amount, penalty: 0, interest: 0, principal: 0 };
      const pp = Math.min(penDue, amt); row.penalty = pp; penDue -= pp; amt -= pp;
      if (m.kind === 'settlement') { // a top-up clears principal first; interest not yet due was waived
        for (const x of left) { const b = Math.min(x.p, amt); x.p -= b; amt -= b; row.principal += b; }
        for (const x of left) { const a = Math.min(x.i, amt); x.i -= a; amt -= a; row.interest += a; }
      } else for (const x of left) { if (amt <= 0) break; const a = Math.min(x.i, amt); x.i -= a; amt -= a; row.interest += a; const b = Math.min(x.p, amt); x.p -= b; amt -= b; row.principal += b; }
      row.principal += amt; // overpayment
      rows.push(row);
    }
    out.set(loanId, rows);
  }
  return out;
}

/** What it costs today to close a loan early (used for top-ups): unpaid principal + interest already due + unpaid penalties.
 *  Interest on instalments not yet due is waived when the setting allows it. */
async function payoff(loanId, waiveFuture = true) {
  const L = await recompute(loanId);
  const t = today();
  let principal = 0, interestDue = 0, interestFuture = 0;
  for (const i of await db.prepare('SELECT * FROM installments WHERE loan_id = ? ORDER BY n').all(loanId)) {
    const ui = Math.max(0, i.interest - i.paid), up = i.total - i.paid - ui;
    principal += up; if (i.due_date <= t) interestDue += ui; else interestFuture += ui;
  }
  const pen = (await db.prepare('SELECT COALESCE(SUM(amount),0) s FROM penalties WHERE loan_id = ?').get(loanId)).s;
  const penUnpaid = Math.max(0, pen - (L.paid || 0));
  const amount = principal + interestDue + penUnpaid + (waiveFuture ? 0 : interestFuture);
  return { amount, principal, interest_due: interestDue, penalties: penUnpaid, waived: Math.max(0, L.balance - amount), balance: L.balance };
}

async function recomputeAll() { for (const l of await db.prepare("SELECT id FROM loans WHERE status IN ('active','defaulted')").all()) await recompute(l.id); }

module.exports = { buildSchedule, quote, recompute, recomputeAll, addPeriods, allocations, allocationsFor, payoff };
