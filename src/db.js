// KUWEZESHANA – database. Two ways to run:
//  * a SQLite file on the server's disk (VPS, Hostinger, Render, cPanel, Docker) – the default;
//  * Turso (hosted SQLite, libSQL) when TURSO_DATABASE_URL is set – for hosts with no lasting disk, such as Vercel.
// Every query is async (await db.prepare(sql).get(...)). A transaction runs its function with the
// transaction attached (AsyncLocalStorage), so helpers called inside it (audit, nextNo…) join it.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('node:async_hooks');

const TURSO_URL = process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || '';
const ON_VERCEL = !!(process.env.VERCEL || process.env.VERCEL_ENV);

// ---------------------------------------------------------------- engines
// Local file: better-sqlite3 when it installed, otherwise the SQLite built into Node.js 22.13+.
function openLocal(file) {
  let Better = null;
  if (process.env.KW_SQLITE !== 'node') { try { Better = require('better-sqlite3'); } catch { Better = null; } }
  let raw, prep;
  if (Better) { raw = new Better(file); prep = (sql) => raw.prepare(sql); }
  else { const { DatabaseSync } = require('node:sqlite'); raw = new DatabaseSync(file); prep = (sql) => raw.prepare(sql); }
  const cache = new Map();
  const stmt = (sql) => { let st = cache.get(sql); if (!st) { st = prep(sql); if (cache.size > 500) cache.clear(); cache.set(sql, st); } return st; };
  return {
    engine: Better ? 'better-sqlite3' : 'node:sqlite',
    async execute(sql, args, mode) {
      const st = stmt(sql);
      if (mode === 'run') { const r = st.run(...args); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; }
      if (mode === 'get') return { rows: [st.get(...args)].filter((x) => x !== undefined) };
      return { rows: st.all(...args) };
    },
    async executeMultiple(sql) { raw.exec(sql); },
    async begin() { raw.exec('BEGIN IMMEDIATE'); return { commit: async () => raw.exec('COMMIT'), rollback: async () => raw.exec('ROLLBACK'), execute: this.execute }; },
    async backup(dest) { raw.exec(`VACUUM INTO '${String(dest).replace(/'/g, "''")}'`); },
    async pragma(p) { raw.exec('PRAGMA ' + p); },
  };
}
// Turso / libSQL (also works with url "file:..." for testing).
function openLibsql(url) {
  const { createClient } = require('@libsql/client');
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || undefined, intMode: 'number' });
  const shape = (r, mode) => {
    if (mode === 'run') return { changes: Number(r.rowsAffected), lastInsertRowid: r.lastInsertRowid == null ? 0 : Number(r.lastInsertRowid) };
    const rows = r.rows.map((row) => { const o = {}; r.columns.forEach((c, i) => { o[c] = row[i]; }); return o; });
    return { rows: mode === 'get' ? rows.slice(0, 1) : rows };
  };
  const ex = (target) => async (sql, args, mode) => shape(await target.execute({ sql, args }), mode);
  return {
    engine: url.startsWith('file:') ? 'libsql (file)' : 'turso',
    execute: ex(client),
    async executeMultiple(sql) { await client.executeMultiple(sql); },
    async begin() { const t = await client.transaction('write'); return { execute: ex(t), commit: async () => { await t.commit(); t.close(); }, rollback: async () => { try { await t.rollback(); } finally { t.close(); } } }; },
    async backup() { throw new Error('Turso keeps its own backups: use the Turso dashboard or CLI (turso db shell / point-in-time restore).'); },
    async pragma(p) { if (/^foreign_keys/i.test(p)) { try { await client.execute('PRAGMA ' + p); } catch { /* not allowed on some plans */ } } },
  };
}

// ---------------------------------------------------------------- where data lives
// On Hostinger the app runs inside ~/domains/<domain>/hbuilds/..., which every deploy replaces, so data goes next to it instead.
// On Vercel the disk does not last: the database must be Turso and uploads go to Vercel Blob (see files.js).
function defaultDataDir() {
  if (ON_VERCEL) return path.join(require('os').tmpdir(), 'kuwezeshana');
  const appDir = path.join(__dirname, '..');
  const mark = `${path.sep}hbuilds${path.sep}`;
  const i = appDir.indexOf(mark);
  if (i > 0) return path.join(appDir.slice(0, i), 'kuwezeshana-data');
  return path.join(appDir, 'data');
}
const DATA_DIR = process.env.DATA_DIR || defaultDataDir();
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

if (ON_VERCEL && !TURSO_URL) {
  throw new Error('On Vercel, set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (Vercel Marketplace → Turso). A local database file would be lost.');
}
// No SECRET_KEY: make one once and keep it beside the database (it protects sessions and authenticator secrets).
if (!process.env.SECRET_KEY || process.env.SECRET_KEY.length < 32) {
  if (ON_VERCEL) throw new Error('On Vercel, set SECRET_KEY (at least 32 random characters) in the project\'s environment variables.');
  const keyFile = path.join(DATA_DIR, 'secret.key');
  let key = '';
  try { key = fs.readFileSync(keyFile, 'utf8').trim(); } catch { /* first start */ }
  if (key.length < 32) {
    key = crypto.randomBytes(48).toString('base64url');
    fs.writeFileSync(keyFile, key + '\n', { mode: 0o600 });
    console.log(`[setup] Created a secret key in ${keyFile}. Keep this file with your backups.`);
  }
  process.env.SECRET_KEY = key;
}

const engine = TURSO_URL ? openLibsql(TURSO_URL) : openLocal(process.env.DB_FILE || path.join(DATA_DIR, 'kuwezeshana.db'));
console.log(`[setup] Database: ${engine.engine}${TURSO_URL ? '' : ' in ' + DATA_DIR}`);

// ---------------------------------------------------------------- async facade
const als = new AsyncLocalStorage();
// One transaction at a time in this process; queries outside a transaction wait while one is open,
// so they never run inside someone else's transaction (the local engine has one connection).
const lock = { tail: Promise.resolve(), held: false };
async function waitIdle() { while (lock.held && !als.getStore()) await lock.tail; }
const clean = (args) => args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : a));
async function exec(sql, args, mode) {
  const store = als.getStore();
  if (store) return store.tx.execute(sql, clean(args), mode);
  await waitIdle();
  return engine.execute(sql, clean(args), mode);
}
const db = {
  engine: engine.engine,
  prepare(sql) {
    return {
      get: async (...a) => (await exec(sql, a, 'get')).rows[0],
      all: async (...a) => (await exec(sql, a, 'all')).rows,
      run: async (...a) => exec(sql, a, 'run'),
    };
  },
  async exec(sql) { if (als.getStore()) throw new Error('db.exec cannot run inside a transaction'); await waitIdle(); return engine.executeMultiple(sql); },
  // db.transaction(async () => {...})() – same calling style as before, now returning a promise.
  transaction(fn) {
    return async (...args) => {
      if (als.getStore()) return fn(...args); // already inside one: join it
      let release; const prev = lock.tail; lock.tail = new Promise((r) => { release = r; });
      await prev; lock.held = true;
      try {
        const tx = await engine.begin();
        try { const out = await als.run({ tx }, () => fn(...args)); await tx.commit(); return out; }
        catch (e) { try { await tx.rollback(); } catch { /* already closed */ } throw e; }
      } finally { lock.held = false; release(); }
    };
  },
  backup: (dest) => engine.backup(dest),
};

const now = () => Date.now();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS roles (key TEXT PRIMARY KEY, name TEXT NOT NULL, perms TEXT NOT NULL DEFAULT '[]');

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('customer','staff')),
  email TEXT UNIQUE, phone TEXT UNIQUE, google_sub TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0, phone_verified INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  full_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','inactive')),
  is_ceo INTEGER NOT NULL DEFAULT 0,
  role TEXT REFERENCES roles(key),
  extra_perms TEXT NOT NULL DEFAULT '[]',
  role_requested TEXT, admin_request INTEGER NOT NULL DEFAULT 0,
  totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  invited_by INTEGER, created_at INTEGER NOT NULL, last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  csrf TEXT NOT NULL, mfa_ok INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  ip TEXT, device TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS otps (
  id INTEGER PRIMARY KEY, channel TEXT NOT NULL, target TEXT NOT NULL, purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
  meta TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS otps_target ON otps(target, purpose);

-- "Remember this device": skips the second step on a known device for 30 days
CREATE TABLE IF NOT EXISTS trusted_devices (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  device TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trusted_devices_user ON trusted_devices(user_id);

CREATE TABLE IF NOT EXISTS login_events (
  id INTEGER PRIMARY KEY, user_id INTEGER, at INTEGER NOT NULL, event TEXT NOT NULL, ip TEXT, device TEXT, detail TEXT
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor_id INTEGER, action TEXT NOT NULL, detail TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, n INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, rate_pct REAL NOT NULL, interest_type TEXT NOT NULL CHECK (interest_type IN ('flat','reducing')),
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly')), installments INTEGER NOT NULL,
  fee_pct REAL NOT NULL DEFAULT 0, penalty_pct REAL NOT NULL DEFAULT 0,
  min_amount INTEGER NOT NULL, max_amount INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS borrowers (
  id INTEGER PRIMARY KEY, acct_no TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL,
  nida TEXT UNIQUE, phone TEXT UNIQUE NOT NULL, email TEXT, gender TEXT, dob TEXT, occupation TEXT, biz_name TEXT,
  region TEXT, district TEXT, ward TEXT, street TEXT,
  kin_name TEXT, kin_phone TEXT, kin_rel TEXT, guar_name TEXT, guar_phone TEXT, guar_nida TEXT, tin TEXT,
  officer_id INTEGER REFERENCES users(id), status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','blacklisted')),
  source TEXT NOT NULL DEFAULT 'office', user_id INTEGER UNIQUE REFERENCES users(id),
  kyc_verified_by INTEGER, kyc_verified_at INTEGER, notes TEXT,
  created_by INTEGER, created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_forms (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  data TEXT NOT NULL DEFAULT '{}', consent_at INTEGER,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','completed')),
  borrower_id INTEGER REFERENCES borrowers(id), updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY, owner_type TEXT NOT NULL CHECK (owner_type IN ('customer','borrower','employee')),
  owner_id INTEGER NOT NULL, doc_type TEXT NOT NULL, original_name TEXT, stored_name TEXT NOT NULL,
  mime TEXT NOT NULL, size INTEGER NOT NULL, uploaded_by INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner_type, owner_id);

CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY, loan_no TEXT UNIQUE NOT NULL, borrower_id INTEGER NOT NULL REFERENCES borrowers(id),
  product_id INTEGER REFERENCES products(id), product_name TEXT,
  principal INTEGER NOT NULL, rate_pct REAL NOT NULL, interest_type TEXT NOT NULL, frequency TEXT NOT NULL,
  installments INTEGER NOT NULL, fee_pct REAL NOT NULL DEFAULT 0, penalty_pct REAL NOT NULL DEFAULT 0,
  purpose TEXT, source TEXT NOT NULL DEFAULT 'office',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','active','paid','defaulted','written_off')),
  applied_by INTEGER, applied_at INTEGER NOT NULL,
  decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
  disbursed_by INTEGER, disbursed_at INTEGER, disburse_channel TEXT, fee_amount INTEGER DEFAULT 0,
  total_due INTEGER DEFAULT 0, paid INTEGER DEFAULT 0, balance INTEGER DEFAULT 0, arrears INTEGER DEFAULT 0,
  days_late INTEGER DEFAULT 0, next_due TEXT, next_amount INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS installments (
  id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id), n INTEGER NOT NULL,
  due_date TEXT NOT NULL, principal INTEGER NOT NULL, interest INTEGER NOT NULL, total INTEGER NOT NULL,
  paid INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS penalties (
  id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id), amount INTEGER NOT NULL, reason TEXT,
  charged_by INTEGER, at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, receipt_no TEXT UNIQUE NOT NULL, loan_id INTEGER NOT NULL REFERENCES loans(id),
  borrower_id INTEGER NOT NULL REFERENCES borrowers(id), amount INTEGER NOT NULL CHECK (amount > 0),
  channel TEXT NOT NULL CHECK (channel IN ('cash','mobile','bank')), ref TEXT, paid_on TEXT NOT NULL,
  recorded_by INTEGER, recorded_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','reversal_requested','reversed')),
  reversal_reason TEXT, reversal_requested_by INTEGER, reversed_by INTEGER, reversed_at INTEGER
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY, emp_no TEXT UNIQUE NOT NULL, user_id INTEGER UNIQUE REFERENCES users(id),
  full_name TEXT NOT NULL, id_type TEXT NOT NULL DEFAULT 'NIDA', id_number TEXT NOT NULL, tin TEXT,
  phone TEXT, email TEXT, position TEXT, start_date TEXT,
  consent INTEGER NOT NULL DEFAULT 0, consent_at INTEGER, checks TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding','active','suspended','exited')),
  created_by INTEGER, created_at INTEGER NOT NULL
);

-- records that must never change or disappear
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'The audit log cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS login_no_update BEFORE UPDATE ON login_events BEGIN SELECT RAISE(ABORT, 'The sign-in log cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS login_no_delete BEFORE DELETE ON login_events BEGIN SELECT RAISE(ABORT, 'The sign-in log cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS payments_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, 'Payments cannot be deleted; request a reversal'); END;
CREATE TRIGGER IF NOT EXISTS payments_amount_fixed BEFORE UPDATE OF amount, loan_id, borrower_id, paid_on, receipt_no, channel ON payments
  BEGIN SELECT RAISE(ABORT, 'A posted payment cannot be changed; request a reversal'); END;
CREATE TRIGGER IF NOT EXISTS borrowers_no_delete BEFORE DELETE ON borrowers BEGIN SELECT RAISE(ABORT, 'Borrowers cannot be deleted; deactivate instead'); END;
CREATE TRIGGER IF NOT EXISTS loans_no_delete BEFORE DELETE ON loans BEGIN SELECT RAISE(ABORT, 'Loans cannot be deleted'); END;
`;

// ---------------------------------------------------------------- business modules (HR & payroll, finance, CRM, field visits, top-ups)
const SCHEMA2 = `
CREATE TABLE IF NOT EXISTS settlements (
  id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id), by_loan_id INTEGER NOT NULL REFERENCES loans(id),
  amount INTEGER NOT NULL CHECK (amount >= 0), waived INTEGER NOT NULL DEFAULT 0, paid_on TEXT NOT NULL, by_user INTEGER, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, phone TEXT, email TEXT, business TEXT, location TEXT,
  source TEXT, interest TEXT, amount_wanted INTEGER,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','contacted','interested','applied','won','lost')),
  officer_id INTEGER REFERENCES users(id), next_action TEXT, next_date TEXT, borrower_id INTEGER REFERENCES borrowers(id),
  lost_reason TEXT, created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS interactions (
  id INTEGER PRIMARY KEY, lead_id INTEGER REFERENCES leads(id), borrower_id INTEGER REFERENCES borrowers(id), loan_id INTEGER REFERENCES loans(id),
  kind TEXT NOT NULL CHECK (kind IN ('call','sms','whatsapp','visit','meeting','promise','note')),
  note TEXT, promise_date TEXT, promise_amount INTEGER, promise_status TEXT CHECK (promise_status IN ('open','kept','broken')),
  next_date TEXT, by_user INTEGER, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS interactions_b ON interactions(borrower_id);
CREATE INDEX IF NOT EXISTS interactions_l ON interactions(lead_id);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY, borrower_id INTEGER REFERENCES borrowers(id), lead_id INTEGER REFERENCES leads(id),
  purpose TEXT NOT NULL, note TEXT, lat REAL NOT NULL, lng REAL NOT NULL, accuracy REAL, by_user INTEGER NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, exp_no TEXT UNIQUE NOT NULL, spent_on TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0),
  channel TEXT NOT NULL CHECK (channel IN ('cash','mobile','bank')), ref TEXT, payee TEXT, description TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','void')), void_reason TEXT, voided_by INTEGER, voided_at INTEGER,
  source TEXT NOT NULL DEFAULT 'manual', recorded_by INTEGER, recorded_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY, month TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','paid')),
  prepared_by INTEGER, prepared_at INTEGER NOT NULL, approved_by INTEGER, approved_at INTEGER, paid_by INTEGER, paid_at INTEGER, paid_on TEXT,
  totals TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payroll_runs(id), employee_id INTEGER NOT NULL REFERENCES employees(id),
  basic INTEGER NOT NULL, allowances INTEGER NOT NULL DEFAULT 0, gross INTEGER NOT NULL, nssf_ee INTEGER NOT NULL, taxable INTEGER NOT NULL, paye INTEGER NOT NULL,
  advance INTEGER NOT NULL DEFAULT 0, other_ded INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL,
  nssf_er INTEGER NOT NULL, wcf INTEGER NOT NULL, sdl INTEGER NOT NULL, note TEXT, UNIQUE (run_id, employee_id)
);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), kind TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, days INTEGER NOT NULL,
  reason TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by INTEGER, decided_at INTEGER, decision_note TEXT, created_by INTEGER, created_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS expenses_no_delete BEFORE DELETE ON expenses BEGIN SELECT RAISE(ABORT, 'Expenses cannot be deleted; void them instead'); END;
CREATE TRIGGER IF NOT EXISTS expenses_fixed BEFORE UPDATE OF amount, spent_on, category, channel, exp_no ON expenses
  BEGIN SELECT RAISE(ABORT, 'A recorded expense cannot be changed; void it and record it again'); END;
CREATE TRIGGER IF NOT EXISTS payslips_locked BEFORE UPDATE ON payslips WHEN (SELECT status FROM payroll_runs WHERE id = OLD.run_id) != 'draft'
  BEGIN SELECT RAISE(ABORT, 'Approved payroll cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS payslips_no_delete BEFORE DELETE ON payslips WHEN (SELECT status FROM payroll_runs WHERE id = OLD.run_id) != 'draft'
  BEGIN SELECT RAISE(ABORT, 'Approved payroll cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS settlements_no_delete BEFORE DELETE ON settlements BEGIN SELECT RAISE(ABORT, 'Top-up settlements cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS visits_no_change BEFORE UPDATE ON visits BEGIN SELECT RAISE(ABORT, 'Field visits cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS visits_no_delete BEFORE DELETE ON visits BEGIN SELECT RAISE(ABORT, 'Field visits cannot be deleted'); END;
`;
// ---------------------------------------------------------------- defaults
const PERMS = [
  ['dashboard.view_all', 'See the whole-company dashboard'], ['borrowers.view_all', 'See all borrowers (not only their own)'],
  ['borrowers.create', 'Register borrowers'], ['borrowers.edit', 'Edit borrower details'], ['kyc.verify', 'Verify NIDA and documents'],
  ['loans.create', 'Create loan applications'], ['loans.approve', 'Approve or reject loans'], ['loans.disburse', 'Pay out approved loans'],
  ['payments.record', 'Record repayments'], ['payments.reverse', 'Approve payment reversals'], ['penalties.charge', 'Charge late penalties'],
  ['reports.view', 'See reports'], ['staff.manage', 'Manage staff and approvals (CEO only to grant)'], ['settings.manage', 'Change settings and products (CEO only to grant)'],
  ['hr.manage', 'Staff onboarding records (CEO only to grant)'], ['audit.view', 'Read the audit log (CEO only to grant)'], ['data.export', 'Export all data (CEO only to grant)'],
  ['crm.use', 'Prospects, follow-ups and promises to pay'], ['visits.record', 'Record GPS field visits'], ['visits.view_all', 'See all staff field visits'],
  ['loans.topup', 'Create top-up applications'], ['expenses.record', 'Record company expenses'], ['finance.view', 'See profit & loss and cash flow'],
  ['payroll.manage', 'Prepare payroll and see salaries (CEO only to grant)'], ['leave.approve', 'Approve staff leave'],
];
const CEO_ONLY = ['staff.manage', 'settings.manage', 'hr.manage', 'audit.view', 'data.export', 'payroll.manage'];
const ROLES = [
  ['manager', 'Manager', ['dashboard.view_all', 'borrowers.view_all', 'borrowers.create', 'borrowers.edit', 'kyc.verify', 'loans.create', 'loans.approve', 'loans.disburse', 'payments.record', 'payments.reverse', 'penalties.charge', 'reports.view',
    'crm.use', 'visits.record', 'visits.view_all', 'loans.topup', 'expenses.record', 'finance.view', 'leave.approve']],
  ['loan_officer', 'Loan officer', ['borrowers.create', 'borrowers.edit', 'loans.create', 'payments.record', 'crm.use', 'visits.record', 'loans.topup']],
  ['cashier', 'Cashier', ['payments.record', 'expenses.record']],
  ['collector', 'Debt collector', ['payments.record', 'crm.use', 'visits.record']],
  ['marketing', 'Marketing officer', ['borrowers.create', 'crm.use', 'visits.record']],
  ['accountant', 'Accountant', ['dashboard.view_all', 'borrowers.view_all', 'reports.view', 'expenses.record', 'finance.view', 'payroll.manage']],
];
// Permissions added with the business modules (given to the standard roles once on older databases)
const NEW_PERMS = ['crm.use', 'visits.record', 'visits.view_all', 'loans.topup', 'expenses.record', 'finance.view', 'payroll.manage', 'leave.approve'];

const DEFAULT_SETTINGS = {
  company: {
    name: 'Busanda General Company Limited', project: 'KUWEZESHANA', address: 'Dar es Salaam, Tanzania',
    help_phone: '+255612725935', whatsapp: '+255713395562', help_email: '', help_hours: 'Jumatatu–Jumamosi, 8:00–17:00',
    mobile_money: '', bank: '',
  },
  security: { require_mfa: true, staff_idle_minutes: 15, customer_idle_minutes: 30, staff_hours_start: '', staff_hours_end: '', require_onboarding: true },
  lending: { multi_loan: false, min_age: 18, customer_docs: ['id_front', 'photo'], topup_min_paid_pct: 30, topup_waive_future_interest: true },
  onboarding: { checks: ['idVerified', 'policeCleared', 'refsChecked', 'contractSigned', 'conductSigned', 'fingerprint'], docs: ['photo', 'idcopy', 'contract', 'fingerprint'] },
  // Tanzania Mainland payroll, 2025/26 rates. The CEO confirms with the accountant and can change them in Settings.
  payroll: {
    paye_bands: [[270000, 0], [520000, 8], [760000, 20], [1000000, 25], [null, 30]],
    nssf_employee_pct: 10, nssf_employer_pct: 10, wcf_pct: 0.5, sdl_pct: 3.5, sdl_applies: false,
  },
  finance: {
    expense_categories: ['Rent', 'Salaries & wages', 'Staff allowances', 'Transport & fuel', 'Airtime & internet', 'Electricity & water', 'Office supplies', 'Marketing',
      'Bank & mobile money charges', 'Licences & fees', 'Taxes', 'Repairs & maintenance', 'Professional fees', 'Security', 'Other'],
    leave_kinds: ['Annual', 'Sick', 'Maternity', 'Paternity', 'Compassionate', 'Unpaid'],
  },
};
// ---------------------------------------------------------------- first start / upgrade (runs once per process)
// Two servers can start at the same moment on a new database (Vercel starts several copies), so every
// step here must be safe to run twice at once: a column another copy just added is fine.
async function addCol(table, col, def) {
  if ((await db.prepare(`PRAGMA table_info(${table})`).all()).some((c) => c.name === col)) return;
  try { await db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); }
  catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }
}
async function setup() {
  if (!TURSO_URL) { await engine.pragma('journal_mode = WAL'); await engine.pragma('busy_timeout = 5000'); }
  await engine.pragma('foreign_keys = ON');
  await db.exec(SCHEMA);
  await db.exec(SCHEMA2);
  await db.exec(require('./integrations').SCHEMA); // API keys and webhooks
  await db.exec(require('./analytics').SCHEMA); // website & app visitor counts
  await addCol('loans', 'topup_of', 'INTEGER REFERENCES loans(id)');
  await addCol('loans', 'settled_amount', 'INTEGER DEFAULT 0');
  await addCol('loans', 'closed_at', 'INTEGER');
  await addCol('loans', 'written_off_amount', 'INTEGER DEFAULT 0');
  await addCol('payments', 'lat', 'REAL');
  await addCol('payments', 'lng', 'REAL');
  await addCol('borrowers', 'home_lat', 'REAL');
  await addCol('borrowers', 'home_lng', 'REAL');
  await addCol('borrowers', 'lead_id', 'INTEGER');
  await addCol('users', 'roles', "TEXT NOT NULL DEFAULT '[]'"); // several roles per staff member (the main one is also in role)
  for (const [c, d] of [['basic_salary', 'INTEGER DEFAULT 0'], ['allowances', 'INTEGER DEFAULT 0'], ['pay_channel', "TEXT DEFAULT 'bank'"], ['bank_name', 'TEXT'], ['bank_account', 'TEXT'],
    ['nssf_no', 'TEXT'], ['leave_days', 'INTEGER DEFAULT 28'], ['contract_type', "TEXT DEFAULT 'permanent'"], ['exit_date', 'TEXT']]) await addCol('employees', c, d);
  for (const [k, n, p] of ROLES) await db.prepare('INSERT OR IGNORE INTO roles (key, name, perms) VALUES (?, ?, ?)').run(k, n, JSON.stringify(p));
  // Older databases: give the standard roles the permissions for the new modules (once)
  if (!(await db.prepare("SELECT 1 FROM settings WHERE key = 'modules_v2'").get())) {
    for (const [k, , p] of ROLES) {
      const row = await db.prepare('SELECT perms FROM roles WHERE key = ?').get(k); const cur = new Set(JSON.parse(row.perms));
      for (const x of p) if (NEW_PERMS.includes(x)) cur.add(x);
      await db.prepare('UPDATE roles SET perms = ? WHERE key = ?').run(JSON.stringify([...cur]), k);
    }
    await db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('modules_v2', 'true')").run();
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) await db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, JSON.stringify(v));
  // In one write transaction, so two copies starting together cannot both add the sample products.
  await db.transaction(async () => {
    if (await db.prepare('SELECT 1 FROM products LIMIT 1').get()) return;
    // Sample terms – the CEO confirms or changes them in Settings → Loan products.
    const p = db.prepare('INSERT INTO products (name, rate_pct, interest_type, frequency, installments, fee_pct, penalty_pct, min_amount, max_amount) VALUES (?,?,?,?,?,?,?,?,?)');
    await p.run('Mkopo wa Biashara (business)', 10, 'flat', 'weekly', 12, 2, 5, 100000, 3000000);
    await p.run('Mkopo wa Kikundi (group)', 8, 'flat', 'weekly', 16, 1, 5, 50000, 1000000);
    await p.run('Mkopo wa Mshahara (salary)', 5, 'reducing', 'monthly', 6, 2, 3, 200000, 5000000);
    await p.run('Mkopo Binafsi (individual)', 8, 'flat', 'monthly', 6, 2, 5, 100000, 5000000);
  })();
  await ensureCeo();
  const ceo = await db.prepare('SELECT COUNT(*) n FROM users WHERE is_ceo = 1').get();
  console.log(`[setup] CEO account: ${ceo.n ? 'registered' : 'not registered yet'} · CEO_EMAIL ${process.env.CEO_EMAIL ? 'set' : 'missing'} · CEO_PHONE ${process.env.CEO_PHONE ? 'set' : 'missing'}`);
}
/** Creates the CEO account automatically from CEO_EMAIL / CEO_PHONE (set by the owner on the server), if none exists.
 *  An existing staff account with that e-mail or phone (e.g. a half-finished registration) is promoted instead.
 *  The CEO then signs in with a one-time code sent to that e-mail or phone. */
async function ensureCeo() {
  if (await db.prepare('SELECT 1 FROM users WHERE is_ceo = 1').get()) return;
  const { normPhone, normEmail } = require('./util');
  const email = normEmail(process.env.CEO_EMAIL || '') || null;
  const phone = normPhone(process.env.CEO_PHONE || '') || null;
  if (!email && !phone) return;
  await db.transaction(async () => {
    if (await db.prepare('SELECT 1 FROM users WHERE is_ceo = 1').get()) return;
    // a customer account can't share the CEO's contact; only use what is free or already the CEO's own staff account
    const owner = async (col, v) => (v ? db.prepare(`SELECT id, kind FROM users WHERE ${col} = ?`).get(v) : null);
    const byEmail = await owner('email', email), byPhone = await owner('phone', phone);
    const staff = [byEmail, byPhone].find((x) => x && x.kind === 'staff');
    const id = staff ? staff.id : (await db.prepare("INSERT INTO users (kind, full_name, status, created_at) VALUES ('staff', 'CEO', 'active', ?)").run(now())).lastInsertRowid;
    if (email && (!byEmail || byEmail.id === id)) await db.prepare('UPDATE users SET email = ?, email_verified = 1 WHERE id = ?').run(email, id);
    if (phone && (!byPhone || byPhone.id === id)) await db.prepare('UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?').run(phone, id);
    await db.prepare("UPDATE users SET is_ceo = 1, status = 'active', role = NULL, full_name = COALESCE(NULLIF(full_name, ''), 'CEO') WHERE id = ?").run(id);
    await audit(id, 'CEO account created automatically', [email, phone].filter(Boolean).join(' / '));
  })();
}

// If setup fails (database briefly unreachable, a race), the next request tries again instead of the
// server staying broken until it is restarted.
let setupRun = null;
async function setupWithRetry() {
  for (let attempt = 1; ; attempt++) {
    try { return await setup(); }
    catch (e) {
      // another copy is setting up at the same moment: wait a little and go again
      if (attempt >= 6 || !/busy|locked|duplicate column|already exists/i.test(String(e.message))) throw e;
      await new Promise((r) => setTimeout(r, 150 * attempt + Math.random() * 200));
    }
  }
}
function ensureReady() {
  if (!setupRun) setupRun = setupWithRetry().catch((e) => { console.error('[setup] Database setup failed, will retry on the next request:', e); setupRun = null; throw e; });
  return setupRun;
}
const ready = ensureReady();
ready.catch(() => {}); // logged above; requests call ensureReady() again

// ---------------------------------------------------------------- helpers
async function getSetting(key) { const r = await db.prepare('SELECT value FROM settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : DEFAULT_SETTINGS[key]; }
async function setSetting(key, value) { await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value)); }

async function nextNo(name) {
  return db.transaction(async () => {
    await db.prepare('INSERT OR IGNORE INTO counters (name, n) VALUES (?, 0)').run(name);
    return (await db.prepare('UPDATE counters SET n = n + 1 WHERE name = ? RETURNING n').get(name)).n;
  })();
}
const pad = (n, w = 6) => String(n).padStart(w, '0');

// Hash-chained audit log: each entry includes the previous entry's hash, so any tampering breaks the chain.
// Runs in a transaction so two entries written at the same moment cannot both claim the same previous hash.
async function audit(actorId, action, detail = '') {
  return db.transaction(async () => {
    const last = await db.prepare('SELECT hash FROM audit ORDER BY id DESC LIMIT 1').get();
    const prev = last ? last.hash : 'genesis';
    const at = now();
    const d = String(detail).slice(0, 2000);
    const hash = crypto.createHash('sha256').update(`${prev}|${at}|${actorId ?? ''}|${action}|${d}`).digest('hex');
    await db.prepare('INSERT INTO audit (at, actor_id, action, detail, prev_hash, hash) VALUES (?,?,?,?,?,?)').run(at, actorId ?? null, action, d, prev, hash);
  })();
}
async function verifyAudit() {
  let prev = 'genesis', n = 0;
  for (const r of await db.prepare('SELECT * FROM audit ORDER BY id').all()) {
    const h = crypto.createHash('sha256').update(`${prev}|${r.at}|${r.actor_id ?? ''}|${r.action}|${r.detail}`).digest('hex');
    if (r.prev_hash !== prev || r.hash !== h) return { ok: false, brokenAt: r.id, checked: n };
    prev = r.hash; n++;
  }
  return { ok: true, checked: n };
}

module.exports = { ensureCeo, db, ready, ensureReady, now, getSetting, setSetting, nextNo, pad, audit, verifyAudit, PERMS, CEO_ONLY, DATA_DIR, ON_VERCEL, TURSO_URL };
