// Customer registration: what is required, and the automatic creation of the loan account.
const { db, now, getSetting, nextNo, pad, audit } = require('./db');
const { normPhone, digits, ageOn, bad } = require('./util');

const FIELDS = ['full_name', 'nida', 'phone', 'dob', 'gender', 'occupation', 'biz_name', 'region', 'district', 'ward', 'street',
  'kin_name', 'kin_phone', 'kin_rel', 'guar_name', 'guar_phone', 'guar_nida', 'tin'];
const DOC_NAMES = { id_front: ['Picha ya kitambulisho cha NIDA', 'Photo of your NIDA card'], photo: ['Picha yako ndogo (passport)', 'Passport-size photo of you'], biz_licence: ['Picha ya leseni ya biashara', 'Photo of your business licence'] };

function cleanForm(input) {
  const f = {};
  for (const k of FIELDS) f[k] = String(input?.[k] ?? '').trim().slice(0, 120);
  f.nida = digits(f.nida); f.guar_nida = digits(f.guar_nida); f.tin = digits(f.tin);
  for (const k of ['phone', 'kin_phone', 'guar_phone']) f[k] = normPhone(f[k]) || f[k];
  if (f.gender && !['Female', 'Male'].includes(f.gender)) f.gender = '';
  if (f.dob && !/^\d{4}-\d{2}-\d{2}$/.test(f.dob)) f.dob = '';
  return f;
}

/** List of [sw, en] requirement messages still missing. */
async function missing(user, form, consentAt) {
  const m = [], M = (sw, en) => m.push([sw, en]);
  const f = form || {};
  if (String(f.full_name || '').split(/\s+/).filter(Boolean).length < 2) M('Jina kamili (angalau majina mawili)', 'Full name (at least two names)');
  if (!/^\d{20}$/.test(f.nida || '')) M('Namba ya NIDA ya tarakimu 20', 'NIDA number of 20 digits');
  const ph = normPhone(f.phone);
  if (!ph) M('Namba sahihi ya simu ya Tanzania', 'A valid Tanzanian mobile number');
  else if (!(user.phone === ph && user.phone_verified)) M('Thibitisha simu yako kwa namba ya siri ya SMS', 'Verify your phone with an SMS code');
  const minAge = (await getSetting('lending')).min_age || 18;
  if (ageOn(f.dob) < minAge) M(`Tarehe ya kuzaliwa (miaka ${minAge} au zaidi)`, `Date of birth (${minAge} years or older)`);
  if (!f.occupation) M('Kazi au biashara', 'Occupation or business');
  if (!f.region || !f.district || !f.ward) M('Anwani: mkoa, wilaya na kata', 'Address: region, district and ward');
  if (!f.kin_name || !normPhone(f.kin_phone)) M('Jina na simu ya ndugu wa karibu', 'Next of kin name and phone');
  if (!f.guar_name || !normPhone(f.guar_phone)) M('Jina na simu ya mdhamini', 'Guarantor name and phone');
  if (ph && (normPhone(f.kin_phone) === ph || normPhone(f.guar_phone) === ph)) M('Ndugu na mdhamini wawe na simu zao wenyewe', 'Next of kin and guarantor need their own phone numbers');
  for (const d of (await getSetting('lending')).customer_docs || []) {
    if (!await db.prepare("SELECT 1 FROM documents WHERE owner_type = 'customer' AND owner_id = ? AND doc_type = ?").get(user.id, d)) M(DOC_NAMES[d]?.[0] || d, DOC_NAMES[d]?.[1] || d);
  }
  if (!consentAt) M('Ridhaa ya kuhifadhi na kuhakiki taarifa zako', 'Consent to keep and check your information');
  if (/^\d{20}$/.test(f.nida || '') && await db.prepare('SELECT 1 FROM borrowers WHERE nida = ? AND (user_id IS NULL OR user_id != ?)').get(f.nida, user.id))
    M('Namba hii ya NIDA tayari ina akaunti. Wasiliana na ofisi ili tuiunganishe.', 'This NIDA number already has an account. Contact the office so we can link it.');
  if (ph && await db.prepare('SELECT 1 FROM borrowers WHERE phone = ? AND (user_id IS NULL OR user_id != ?)').get(ph, user.id))
    M('Namba hii ya simu tayari ina akaunti. Wasiliana na ofisi.', 'This phone number already has an account. Contact the office.');
  return m;
}

/** Creates the borrower (KUW-…) automatically once nothing is missing. */
async function complete(user) {
  return db.transaction(async () => {
    const row = await db.prepare('SELECT * FROM customer_forms WHERE user_id = ?').get(user.id);
    if (!row) throw bad('Fill in the registration form first');
    if (row.borrower_id) return await db.prepare('SELECT * FROM borrowers WHERE id = ?').get(row.borrower_id);
    const f = JSON.parse(row.data);
    const m = await missing(user, f, row.consent_at);
    if (m.length) throw bad('Still missing: ' + m.map((x) => x[1]).join('; '));
    const acct = 'KUW-' + pad(await nextNo('account'));
    const r = await db.prepare(`INSERT INTO borrowers (acct_no, full_name, nida, phone, email, gender, dob, occupation, biz_name, region, district, ward, street,
      kin_name, kin_phone, kin_rel, guar_name, guar_phone, guar_nida, tin, source, user_id, notes, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'online', ?, ?, ?, ?)`).run(
      acct, f.full_name.replace(/\s+/g, ' '), f.nida, normPhone(f.phone), user.email, f.gender || null, f.dob, f.occupation, f.biz_name || null, f.region, f.district, f.ward, f.street || null,
      f.kin_name, normPhone(f.kin_phone), f.kin_rel || null, f.guar_name, normPhone(f.guar_phone), f.guar_nida || null, f.tin || null,
      user.id, 'Registered online by the customer', user.id, now());
    const bid = r.lastInsertRowid;
    await db.prepare("UPDATE documents SET owner_type = 'borrower', owner_id = ? WHERE owner_type = 'customer' AND owner_id = ?").run(bid, user.id);
    await db.prepare("UPDATE customer_forms SET status = 'completed', borrower_id = ?, updated_at = ? WHERE user_id = ?").run(bid, now(), user.id);
    await db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(f.full_name, user.id);
    await audit(user.id, 'Customer account created automatically', `${acct} ${f.full_name} (online registration)`);
    return await db.prepare('SELECT * FROM borrowers WHERE id = ?').get(bid);
  })();
}

module.exports = { FIELDS, DOC_NAMES, cleanForm, missing, complete };
