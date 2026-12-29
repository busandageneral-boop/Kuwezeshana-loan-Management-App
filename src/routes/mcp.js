// MCP server (Model Context Protocol, Streamable HTTP, stateless) at /mcp.
// Lets AI assistants (Claude, ChatGPT and others) look up borrowers, loans and repayments and record repayments,
// using the same API keys and permissions as the REST API.
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { keyFrom } = require('../integrations');
const { OPS } = require('../apiops');
const pkg = require('../../package.json');

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const str = { type: 'string' }, int = { type: 'integer' };
const TOOLS = [
  { name: 'list_products', title: 'Loan products', description: 'List the loan products (rates, interest type, instalments, limits). Amounts in TZS.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, run: (k) => OPS.products(k) },
  { name: 'search_borrowers', title: 'Search borrowers', description: 'Find borrowers by name, account number (KUW-…) or phone. Optional status: active, inactive, blacklisted.', inputSchema: { type: 'object', properties: { q: str, status: str, limit: int } }, annotations: { readOnlyHint: true }, run: (k, a) => OPS.borrowers(k, a) },
  { name: 'get_borrower', title: 'Borrower details', description: 'One borrower by account number (e.g. KUW-000123) or id, with their loans.', inputSchema: { type: 'object', properties: { account_no: str, id: int } }, annotations: { readOnlyHint: true }, run: (k, a) => OPS.borrower(k, a) },
  { name: 'list_loans', title: 'List loans', description: 'List loans. Filters: status (pending, approved, active, paid, defaulted, written_off), account_no, late=true for loans in arrears.', inputSchema: { type: 'object', properties: { status: str, account_no: str, late: { type: 'boolean' }, limit: int } }, annotations: { readOnlyHint: true }, run: (k, a) => OPS.loans(k, a) },
  { name: 'get_loan', title: 'Loan details', description: 'One loan by loan number (e.g. LN-000045) or id, with balance, arrears and the repayment schedule.', inputSchema: { type: 'object', properties: { loan_no: str, loan_id: int } }, annotations: { readOnlyHint: true }, run: (k, a) => OPS.loan(k, a) },
  { name: 'list_payments', title: 'List repayments', description: 'List repayments. Filters: from / to (YYYY-MM-DD), loan_no, reference.', inputSchema: { type: 'object', properties: { from: str, to: str, loan_no: str, reference: str, limit: int } }, annotations: { readOnlyHint: true }, run: (k, a) => OPS.payments(k, a) },
  { name: 'business_summary', title: 'Business summary', description: 'Outstanding portfolio, arrears, PAR30, this month\'s collections and pending applications.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, run: (k) => OPS.summary(k) },
  { name: 'record_payment', title: 'Record a repayment', description: 'Record a mobile money or bank repayment on a loan. Needs loan_no, amount (TZS), channel (mobile, mpesa, mixx, airtel, halopesa or bank) and the transaction reference. Repeating the same reference returns the first receipt.', inputSchema: { type: 'object', properties: { loan_no: str, amount: int, channel: str, reference: str, paid_on: str }, required: ['loan_no', 'amount', 'channel', 'reference'] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, run: (k, a) => OPS.recordPayment(k, a) },
  { name: 'add_prospect', title: 'Add a prospect', description: 'Add a prospect (possible new borrower) to the CRM. Needs full_name and a phone or email.', inputSchema: { type: 'object', properties: { full_name: str, phone: str, email: str, business: str, location: str, interest: str, amount_wanted: int }, required: ['full_name'] }, annotations: { readOnlyHint: false, destructiveHint: false }, run: (k, a) => OPS.createLead(k, a) },
];

const r = require('../util').asyncRouter(express.Router());
r.use(rateLimit({ windowMs: 60e3, limit: Number(process.env.API_RATE_LIMIT || 120), standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => 'm:' + crypto.createHash('sha256').update(String(req.get('Authorization') || req.ip)).digest('hex').slice(0, 32) }));
// Browsers on other websites may not call this server (no CORS); AI clients run outside the browser.
r.use((req, res, next) => { const o = req.get('Origin'); if (o) { try { if (new URL(o).host !== req.get('host')) return res.status(403).json({ error: 'Origin not allowed' }); } catch { return res.status(403).end(); } } next(); });

const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
async function handle(msg, key) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcErr(msg?.id, -32600, 'Invalid request');
  const { id, method, params = {} } = msg;
  const isNote = id === undefined || id === null;
  switch (method) {
    case 'initialize': {
      const v = VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      return { jsonrpc: '2.0', id, result: { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'kuwezeshana', title: 'KUWEZESHANA loans', version: pkg.version },
        instructions: 'KUWEZESHANA microfinance (Tanzania). Amounts are whole TZS. Borrower accounts look like KUW-000123, loans LN-000045, receipts RC-000301. Only record a repayment when the user gives a real transaction reference.' } };
    }
    case 'ping': return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list': return { jsonrpc: '2.0', id, result: { tools: TOOLS.filter((t) => allowed(t, key)).map(({ run, ...t }) => t) } };
    case 'tools/call': {
      const t = TOOLS.find((x) => x.name === params.name);
      if (!t) return rpcErr(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const out = await t.run(key, params.arguments || {});
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: Array.isArray(out) ? { data: out } : out, isError: false } };
      } catch (e) { return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: e.message || 'Error' }], isError: true } }; }
    }
    default:
      if (isNote) return null; // notifications/initialized and other notifications need no reply
      return rpcErr(id, -32601, `Method not found: ${method}`);
  }
}
const SCOPE_OF = { list_products: 'products:read', search_borrowers: 'borrowers:read', get_borrower: 'borrowers:read', list_loans: 'loans:read', get_loan: 'loans:read', list_payments: 'payments:read', business_summary: 'reports:read', record_payment: 'payments:write', add_prospect: 'leads:write' };
const allowed = (t, key) => key.scopes.has(SCOPE_OF[t.name]);

r.post('/', async (req, res) => {
  let key;
  try { key = await keyFrom(req); } catch (e) {
    res.set('WWW-Authenticate', 'Bearer realm="kuwezeshana", error="invalid_token"');
    return res.status(401).json(rpcErr(req.body?.id, -32001, e.message));
  }
  const body = req.body;
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(m, key)))).filter(Boolean);
    return out.length ? res.json(out) : res.status(202).end();
  }
  const out = await handle(body, key);
  if (!out) return res.status(202).end();
  if (body?.method === 'initialize') res.set('Mcp-Session-Id', crypto.randomUUID());
  res.json(out);
});
r.get('/', (req, res) => res.status(405).set('Allow', 'POST').json({ error: 'This MCP server uses POST (Streamable HTTP, no event stream).' }));
r.delete('/', (req, res) => res.status(405).set('Allow', 'POST').end());

module.exports = r;
