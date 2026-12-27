// Payroll: PAYE (monthly bands), NSSF, WCF and SDL. Rates come from Settings → Payroll so the CEO can update them when TRA changes them.

/** PAYE on a month's taxable pay. bands = [[upper limit or null, rate %], ...] in order. */
function paye(taxable, bands) {
  let tax = 0, lower = 0;
  for (const [upper, rate] of bands) {
    if (taxable <= lower) break;
    const top = upper == null ? taxable : Math.min(taxable, upper);
    tax += ((top - lower) * rate) / 100;
    if (upper == null) break;
    lower = upper;
  }
  return Math.round(tax);
}

/** One employee's payslip for a month. */
/** cfg: the payroll settings (await getSetting('payroll')). */
function payslip({ basic, allowances = 0, advance = 0, other_ded = 0 }, cfg) {
  if (!cfg) throw new Error('payslip needs the payroll settings');
  const gross = Math.round(basic + allowances);
  const nssf_ee = Math.round((gross * cfg.nssf_employee_pct) / 100);
  const taxable = gross - nssf_ee;
  const tax = paye(taxable, cfg.paye_bands);
  const net = gross - nssf_ee - tax - Math.round(advance) - Math.round(other_ded);
  return {
    basic: Math.round(basic), allowances: Math.round(allowances), gross, nssf_ee, taxable, paye: tax, advance: Math.round(advance), other_ded: Math.round(other_ded), net,
    nssf_er: Math.round((gross * cfg.nssf_employer_pct) / 100), wcf: Math.round((gross * cfg.wcf_pct) / 100), sdl: cfg.sdl_applies ? Math.round((gross * cfg.sdl_pct) / 100) : 0,
  };
}

function totals(slips) {
  const t = { employees: slips.length };
  for (const k of ['gross', 'nssf_ee', 'paye', 'advance', 'other_ded', 'net', 'nssf_er', 'wcf', 'sdl']) t[k] = slips.reduce((a, s) => a + s[k], 0);
  t.employer_cost = t.gross + t.nssf_er + t.wcf + t.sdl;
  return t;
}

module.exports = { paye, payslip, totals };
