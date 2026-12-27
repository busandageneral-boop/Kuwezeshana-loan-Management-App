// Uploaded documents: checked by content (not just the name), stored with random names where the public cannot reach them:
//  * on the server's disk (data folder) by default;
//  * in a PRIVATE Vercel Blob store when the app runs on Vercel (BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID is set).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const multer = require('multer');
const { db, now, DATA_DIR, ON_VERCEL } = require('./db');
const { bad, notFound } = require('./util');

const DIR = path.join(DATA_DIR, 'uploads');
const USE_BLOB = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
if (ON_VERCEL && !USE_BLOB) console.error('[setup] On Vercel, connect a private Blob store (Storage → Blob) or uploaded documents will be lost.');
// Vercel accepts request bodies up to 4.5 MB; the browser shrinks large photos before sending.
const MAX_MB = ON_VERCEL ? 4 : 8;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } });

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.slice(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}

async function saveDoc(file, ownerType, ownerId, docType, uploadedBy) {
  if (!file) throw bad('Choose a file');
  const mime = sniff(file.buffer);
  if (!mime) throw bad('Upload a photo (JPG, PNG, WEBP) or a PDF');
  let stored = crypto.randomBytes(18).toString('hex');
  if (USE_BLOB) {
    const { put } = require('@vercel/blob');
    const pathname = `documents/${stored}`;
    await put(pathname, file.buffer, { access: 'private', addRandomSuffix: false, contentType: mime, cacheControlMaxAge: 60 });
    stored = 'blob:' + pathname;
  } else fs.writeFileSync(path.join(DIR, stored), file.buffer, { mode: 0o600 });
  // keep one current file per type: the old one stays on disk but is no longer linked
  const r = await db.prepare('INSERT INTO documents (owner_type, owner_id, doc_type, original_name, stored_name, mime, size, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(ownerType, ownerId, String(docType).slice(0, 40), String(file.originalname || '').slice(0, 120), stored, mime, file.size, uploadedBy, now());
  return r.lastInsertRowid;
}

async function sendDoc(res, doc) {
  let body;
  if (doc.stored_name.startsWith('blob:')) {
    const { get } = require('@vercel/blob');
    const r = await get(doc.stored_name.slice(5), { access: 'private' });
    if (!r || r.statusCode !== 200) throw notFound('The file is missing from storage');
    body = Readable.fromWeb(r.stream);
  } else {
    const file = path.join(DIR, doc.stored_name);
    if (!fs.existsSync(file)) throw notFound('The file is missing from storage');
    body = fs.createReadStream(file);
  }
  res.setHeader('Content-Type', doc.mime);
  res.setHeader('Content-Disposition', `inline; filename="document-${doc.id}${doc.mime === 'application/pdf' ? '.pdf' : ''}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  body.pipe(res);
}

const listDocs = async (ownerType, ownerId) => db.prepare('SELECT id, doc_type, mime, size, created_at FROM documents WHERE owner_type = ? AND owner_id = ? ORDER BY id DESC').all(ownerType, ownerId);

module.exports = { upload, saveDoc, sendDoc, listDocs, MAX_MB, USE_BLOB };
