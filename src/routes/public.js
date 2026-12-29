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
  const asked = int(req.query.amount) || p.min_amount;
  const amt = Math.min(p.max_amount, Math.max(p.min_amount, asked));
  const n = Math.min(120, Math.max(1, int(req.query.installments) || p.installments));
  const it = ['flat', 'reducing'].includes(req.query.interest_type) ? req.query.interest_type : p.interest_type;
  const q = L.quote({ ...p, principal: amt, installments: n, interest_type: it });
  res.json({ amount: amt, outside_limits: asked !== amt, min_amount: p.min_amount, max_amount: p.max_amount, rate_pct: p.rate_pct, fee_pct: p.fee_pct, interest_type: it, per_installment: q.per_installment, total_repay: q.total_repay, total_interest: q.total_interest, fee: q.fee, received: q.received, installments: n, frequency: p.frequency });
});
module.exports = r;
