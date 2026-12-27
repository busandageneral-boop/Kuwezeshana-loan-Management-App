// Makes a safe copy of the database (works while the app is running): npm run backup
// Copies go to data/backups/ (or BACKUP_DIR). Keep copies off the server too (e-mail, Google Drive, USB).
const fs = require('fs'), path = require('path');
try { fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').forEach((l) => { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch { /* no .env */ }
const { db, ready, DATA_DIR } = require('../src/db');
const dir = process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `kuwezeshana-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
ready.then(() => db.backup(file)).then(() => {
  console.log('Backup saved:', file);
  const all = fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort();
  for (const f of all.slice(0, Math.max(0, all.length - 30))) fs.unlinkSync(path.join(dir, f)); // keep the newest 30
  console.log('Also copy the uploads folder:', path.join(DATA_DIR, 'uploads'));
  console.log('And keep a copy of the secret key file:', path.join(DATA_DIR, 'secret.key'));
}).catch((e) => { console.error('Backup failed:', e.message); process.exit(1); });
