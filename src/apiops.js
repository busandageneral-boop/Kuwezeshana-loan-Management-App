// Operations shared by the REST API (/api/v1) and the MCP server (/mcp). Each one checks the key's permission.
const { db, now, audit } = require('./db');
const { HttpError, bad, str, int, normPhone, normEmail, isEmail, today } = require('./util');
const { needScope, emit } = require('./integrations');
const S = require('./services');

const lim = (v, d = 50) => Math.min(200, Math.max(1, int(v) || d));
const off = (v) => Math.max(0, int(v) || 0);
const dateOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

const borrowerOut = (b) => ({ id: b.id, account_no: b.acct_no, full_name: b.full_name, phone: b.phone, email: b.email || null, status: b.status,
  region: b.region || null, district: b.district || null, documents_verified: !!b.kyc_verified_at, source: b.source, created_at: iso(b.created_at) });
const loanOut = (l) => ({ id: l.id, loan_no: l.loan_no, borrower_id: l.borrower_id, account_no: l.acct_no, borrower: l.full_name, product: l.product_name,
  principal: l.principal, rate_pct: l.rate_pct, interest_type: l.interest_type, frequency: l.frequency, installments: l.installments, fee_pct: l.fee_pct,
  status: l.status, total_due: l.total_due, paid: l.paid, balance: l.balance, arrears: l.arrears, days_late: l.days_late, next_due: l.next_due, next_amount: l.next_amount,
  applied_at: iso(l.applied_at), disbursed_at: iso(l.disbursed_at), source: l.source });
const payOut = (p) => ({ id: p.id, receipt_no: p.receipt_no, loan_no: p.loan_no, account_no: p.acct_no, borrower: p.full_name, amount: p.amount, channel: p.channel,
  reference: p.ref, paid_on: p.paid_on, status: p.status, recorded_at: iso(p.recorded_at) });

async function findLoan(key, { loan_id, loan_no }) {
  const l = loan_no ? await db.prepare('SELECT * FROM loans WHERE loan_no = ?').get(str(loan_no, 30).toUpperCase())
    : await db.prepare('SELECT * FROM loans WHERE id = ?').get(int(loan_id));
  if (!l) throw new HttpError(404, 'Loan not found');
  return l;
}

const OPS = {
  async products(key) {
    needScope(key, 'products:read');
    return (await db.prepare('SELECT id, name, rate_pct, interest_type, frequency, installments, fee_pct, penalty_pct, min_amount, max_amount FROM products WHERE active = 1 ORDER BY id').all());
  },
  async borrowers(key, q = {}) {
    needScope(key, 'borrowers:read');
    const st = ['active', 'inactive', 'blacklisted'].includes(q.status) ? q.status : null, s = str(q.q || q.search, 60);
    const where = ['1=1'], args = [];
    if (st) { where.push('status = ?'); args.push(st); }
    if (s) { where.push('(full_name LIKE ? OR acct_no LIKE ? OR phone LIKE ?)'); const like = `%${s}%`; args.push(like, like, `%${s.replace(/^0/, '')}%`); }
    const rows = await db.prepare(`SELECT * FROM borrowers WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, lim(q.limit), off(q.offset));
    return rows.map(borrowerOut);
  },
  async borrower(key, { id, account_no }) {
    needScope(key, 'borrowers:read');
    const b = account_no ? await db.prepare('SELECT * FROM borrowers WHERE acct_no = ?').get(str(account_no, 30).toUpperCase()) : await db.prepare('SELECT * FROM borrowers WHERE id = ?').get(int(id));
    if (!b) throw new HttpError(404, 'Borrower not found');
    const out = borrowerOut(b);
    if (key.scopes.has('loans:read')) out.loans = (await db.prepare('SELECT l.*, b.acct_no, b.full_name FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.borrower_id = ? ORDER BY l.id DESC').all(b.id)).map(loanOut);
    return out;
  },
  async loans(key, q = {}) {
    needScope(key, 'loans:read');
    const ST = ['pending', 'approved', 'rejected', 'active', 'paid', 'defaulted', 'written_off'];
    const where = ['1=1'], args = [];
    if (ST.includes(q.status)) { where.push('l.status = ?'); args.push(q.status); }
    if (q.borrower_id) { where.push('l.borrower_id = ?'); args.push(int(q.borrower_id)); }
    if (q.account_no) { where.push('b.acct_no = ?'); args.push(str(q.account_no, 30).toUpperCase()); }
    if (String(q.late) === 'true') where.push('l.days_late > 0');
    const rows = await db.prepare(`SELECT l.*, b.acct_no, b.full_name FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ? OFFSET ?`).all(...args, lim(q.limit), off(q.offset));
    return rows.map(loanOut);
  },
  async loan(key, q) {
    needScope(key, 'loans:read');
    const l = await findLoan(key, q);
    const full = await db.prepare('SELECT l.*, b.acct_no, b.full_name FROM loans l JOIN borrowers b ON b.id = l.borrower_id WHERE l.id = ?').get(l.id);
    return { ...loanOut(full), schedule: await db.prepare('SELECT n, due_date, principal, interest, total, paid FROM installments WHERE loan_id = ? ORDER BY n').all(l.id) };
  },
  async payments(key, q = {}) {
    needScope(key, 'payments:read');
    const where = ["1=1"], args = [];
    if (dateOk(q.from)) { where.push('p.paid_on >= ?'); args.push(q.from); }
    if (dateOk(q.to)) { where.push('p.paid_on <= ?'); args.push(q.to); }
    if (q.loan_no) { where.push('l.loan_no = ?'); args.push(str(q.loan_no, 30).toUpperCase()); }
    if (q.reference) { where.push('p.ref = ?'); args.push(str(q.reference, 60)); }
    const rows = await db.prepare(`SELECT p.*, l.loan_no, b.acct_no, b.full_name FROM payments p JOIN loans l ON l.id = p.loan_id JOIN borrowers b ON b.id = p.borrower_id WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ? OFFSET ?`).all(...args, lim(q.limit), off(q.offset));
    return rows.map(payOut);
  },
  async recordPayment(key, body = {}) {
    needScope(key, 'payments:write');
    const l = await findLoan(key, body);
    const channel = { mpesa: 'mobile', 'm-pesa': 'mobile', mixx: 'mobile', tigopesa: 'mobile', airtel: 'mobile', airtelmoney: 'mobile', halopesa: 'mobile', mobile: 'mobile', bank: 'bank', cash: 'cash' }[String(body.channel || '').toLowerCase().replace(/[\s_]/g, '')];
    if (!channel) throw bad('channel must be one of: mobile (or mpesa, mixx, airtel, halopesa), bank, cash');
    if (channel === 'cash') throw bad('Cash payments must be recorded by a staff member in the back office');
    return S.recordPayment({ loan: l, amount: body.amount, channel, ref: body.reference || body.ref, paidOn: body.paid_on, userId: key.owner.id, via: `API key ${key.name}`, duplicateOk: true });
  },
  async summary(key) {
    needScope(key, 'reports:read');
    const month = today().slice(0, 7);
    const g = async (sql, ...a) => db.prepare(sql).get(...a);
    const out = await g("SELECT COALESCE(SUM(balance),0) v, COUNT(*) n FROM loans WHERE status IN ('active','defaulted')");
    const arr = await g("SELECT COALESCE(SUM(arrears),0) v, COUNT(*) n FROM loans WHERE status IN ('active','defaulted') AND arrears > 0");
    const par30 = await g("SELECT COALESCE(SUM(balance),0) v FROM loans WHERE status IN ('active','defaulted') AND days_late > 30");
    const coll = await g("SELECT COALESCE(SUM(amount),0) v, COUNT(*) n FROM payments WHERE status != 'reversed' AND substr(paid_on,1,7) = ?", month);
    const pend = await g("SELECT COUNT(*) n FROM loans WHERE status = 'pending'");
    const nb = await g('SELECT COUNT(*) n FROM borrowers');
    return { as_of: new Date().toISOString(), currency: 'TZS', outstanding_balance: out.v, active_loans: out.n, arrears: arr.v, loans_in_arrears: arr.n,
      par30_balance: par30.v, par30_pct: out.v ? Math.round((par30.v / out.v) * 1000) / 10 : 0, collected_this_month: coll.v, payments_this_month: coll.n, pending_applications: pend.n, borrowers: nb.n };
  },
  async createLead(key, body = {}) {
    needScope(key, 'leads:write');
    const v = { full_name: str(body.full_name || body.name, 120), phone: normPhone(body.phone) || null, email: body.email ? normEmail(body.email) : null,
      business: str(body.business, 120) || null, location: str(body.location, 160) || null, source: str(body.source, 60) || `API: ${key.name}`,
      interest: str(body.interest, 120) || null, amount_wanted: int(body.amount_wanted) || null };
    if (v.full_name.length < 3) throw bad('full_name is required');
    if (!v.phone && !v.email) throw bad('Give a phone or e-mail');
    if (body.phone && !v.phone) throw bad('phone must be a Tanzanian mobile number');
    if (v.email && !isEmail(v.email)) throw bad('email is not valid');
    const open = v.phone && await db.prepare("SELECT id FROM leads WHERE phone = ? AND stage NOT IN ('won','lost')").get(v.phone);
    if (open) return { id: open.id, duplicate: true };
    const cols = Object.keys(v);
    const id = (await db.prepare(`INSERT INTO leads (${cols.join(', ')}, officer_id, created_by, created_at, updated_at) VALUES (${cols.map(() => '?').join(', ')}, NULL, ?, ?, ?)`).run(...cols.map((k) => v[k]), key.owner.id, now(), now())).lastInsertRowid;
    await audit(key.owner.id, 'Added prospect', `${v.full_name} ${v.phone || v.email} (via API key ${key.name})`);
    await emit('lead.created', { id, full_name: v.full_name, phone: v.phone, email: v.email, source: v.source });
    return { id };
  },
};

module.exports = { OPS };
