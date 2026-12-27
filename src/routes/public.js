// Public information for the home page: company details, loan types and the calculator.
const express = require('express');
const { db, getSetting } = require('../db');
const L = require('../loans');
const { bad, int } = require('../util');

const r = require('../util').asyncRouter(express.Router());
r.get('/info', async (req, res) => {
  const c = await getSetting('company');
  res.json({ company: { name: c.name, project: c.project, address: c.address, help_phone: c.help_phone, whatsapp: c.whatsapp, help_email: c.help_email, help_hours: c.help_hours, mobile_money: c.mobile_money, bank: c.bank },
    products: await db.prepare('SELECT id, name, rate_pct, interest_type, frequency, installments, fee_pct, min_amount, max_amount FROM products WHERE active = 1 ORDER BY id').all() });
});
r.get('/quote', async (req, res) => {
  const p = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(req.query.product_id));
  if (!p) throw bad('Choose a loan type');
  const amt = Math.min(p.max_amount, Math.max(p.min_amount, int(req.query.amount) || p.min_amount));
  const q = L.quote({ ...p, principal: amt });
  res.json({ amount: amt, per_installment: q.per_installment, total_repay: q.total_repay, total_interest: q.total_interest, fee: q.fee, received: q.received, installments: p.installments, frequency: p.frequency });
});
module.exports = r;
