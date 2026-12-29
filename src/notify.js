// Sends verification codes by SMS (Beem Africa or Africa's Talking) or e-mail (any SMTP server).
// Without a provider configured, codes are written to the server log (for testing only).
const nodemailer = require('nodemailer');

let mailer = null;
if (process.env.SMTP_URL) mailer = nodemailer.createTransport(process.env.SMTP_URL);
const FROM = process.env.MAIL_FROM || 'KUWEZESHANA <no-reply@localhost>';

async function sendSms(to, text) {
  const dest = to.replace(/\D/g, '');
  if (process.env.BEEM_API_KEY) {
    const auth = Buffer.from(`${process.env.BEEM_API_KEY}:${process.env.BEEM_SECRET_KEY}`).toString('base64');
    const r = await fetch('https://apisms.beem.africa/v1/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
      body: JSON.stringify({ source_addr: process.env.BEEM_SENDER_ID || 'INFO', schedule_time: '', encoding: 0, message: text, recipients: [{ recipient_id: 1, dest_addr: dest }] }),
    });
    if (!r.ok) throw new Error('SMS could not be sent (Beem ' + r.status + ')');
    return 'beem';
  }
  if (process.env.AT_API_KEY) {
    const body = new URLSearchParams({ username: process.env.AT_USERNAME || 'sandbox', to: '+' + dest, message: text });
    if (process.env.AT_SENDER_ID) body.set('from', process.env.AT_SENDER_ID);
    const host = (process.env.AT_USERNAME || 'sandbox') === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
    const r = await fetch(`https://${host}/version1/messaging`, { method: 'POST', headers: { apiKey: process.env.AT_API_KEY, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!r.ok) throw new Error("SMS could not be sent (Africa's Talking " + r.status + ')');
    return 'africastalking';
  }
  console.log(`[dev] SMS to ${to}: ${text}`);
  return 'log';
}

async function sendEmail(to, subject, text, { quiet } = {}) {
  if (mailer) { await mailer.sendMail({ from: FROM, to, subject, text }); return 'smtp'; }
  console.log(quiet ? `[dev] E-mail to ${to}: ${subject} (not sent: no SMTP_URL set)` : `[dev] E-mail to ${to}: ${subject} – ${text}`);
  return 'log';
}

async function sendCode(channel, target, code, purpose) {
  const what = { customer: 'kuingia / kufungua akaunti', staff_login: 'kuingia (wafanyakazi)', step: 'kuthibitisha kuingia', staff_signup: 'kufungua akaunti ya mfanyakazi', verify_phone: 'kuthibitisha simu', reset: 'kubadilisha neno la siri' }[purpose] || 'uthibitisho';
  const text = `KUWEZESHANA: namba yako ya siri ya ${what} ni ${code}. Inaisha baada ya dakika 10. Usimpe mtu yeyote. / Your code is ${code}.`;
  return channel === 'sms' ? sendSms(target, text) : sendEmail(target, `KUWEZESHANA code: ${code}`, text);
}

const providerReady = { sms: !!(process.env.BEEM_API_KEY || process.env.AT_API_KEY), email: !!mailer };
module.exports = { sendCode, sendSms, sendEmail, providerReady };
