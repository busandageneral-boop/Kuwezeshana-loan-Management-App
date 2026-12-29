// REST API for other systems: /api/v1. Authenticate with "Authorization: Bearer kw_live_…" (API keys are created by the CEO).
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { apiAuth, SCOPES, EVENTS } = require('../integrations');
const { OPS } = require('../apiops');
const pkg = require('../../package.json');

const r = require('../util').asyncRouter(express.Router());
const base = (req) => `${req.protocol}://${req.get('host')}`;

// Browsers on other websites may not call the API (no CORS); servers and tools send no Origin header.
r.use((req, res, next) => { const o = req.get('Origin'); if (o) { try { if (new URL(o).host !== req.get('host')) return res.status(403).json({ error: 'Requests from other websites are not allowed. Call the API from your server.' }); } catch { return res.status(403).end(); } } next(); });
r.get('/openapi.json', (req, res) => res.json(openapi(base(req))));
r.get('/', (req, res) => res.json({ name: 'KUWEZESHANA API', version: 'v1', docs: `${base(req)}/api/v1/openapi.json`, mcp: `${base(req)}/mcp`, auth: 'Authorization: Bearer kw_live_…' }));

// every other route needs a valid key; each key has its own request budget
r.use(rateLimit({ windowMs: 60e3, limit: Number(process.env.API_RATE_LIMIT || 120), standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => 'k:' + crypto.createHash('sha256').update(String(req.get('Authorization') || req.get('X-API-Key') || req.ip)).digest('hex').slice(0, 32),
  message: { error: 'Too many requests for this API key. Slow down.' } }));
r.use(apiAuth);

r.get('/me', (req, res) => res.json({ key: req.apiKey.name, prefix: req.apiKey.prefix, scopes: [...req.apiKey.scopes] }));
r.get('/products', async (req, res) => res.json({ data: await OPS.products(req.apiKey) }));
r.get('/borrowers', async (req, res) => res.json({ data: await OPS.borrowers(req.apiKey, req.query) }));
r.get('/borrowers/:id', async (req, res) => res.json(await OPS.borrower(req.apiKey, /^\d+$/.test(req.params.id) ? { id: req.params.id } : { account_no: req.params.id })));
r.get('/loans', async (req, res) => res.json({ data: await OPS.loans(req.apiKey, req.query) }));
r.get('/loans/:id', async (req, res) => res.json(await OPS.loan(req.apiKey, /^\d+$/.test(req.params.id) ? { loan_id: req.params.id } : { loan_no: req.params.id })));
r.get('/payments', async (req, res) => res.json({ data: await OPS.payments(req.apiKey, req.query) }));
r.post('/payments', async (req, res) => { const out = await OPS.recordPayment(req.apiKey, req.body || {}); res.status(out.duplicate ? 200 : 201).json(out); });
r.get('/reports/summary', async (req, res) => res.json(await OPS.summary(req.apiKey)));
r.post('/leads', async (req, res) => { const out = await OPS.createLead(req.apiKey, req.body || {}); res.status(out.duplicate ? 200 : 201).json(out); });
r.use((req, res) => res.status(404).json({ error: 'Not found. See /api/v1/openapi.json' }));

// ------------------------------------------------------------------ OpenAPI 3.1 description
function openapi(server) {
  const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const list = (ref) => ({ description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: `#/components/schemas/${ref}` } } } } } } });
  const one = (ref) => ({ description: 'OK', content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } });
  const q = (name, desc, schema = { type: 'string' }) => ({ name, in: 'query', required: false, description: desc, schema });
  const page = [q('limit', 'Max rows (1–200, default 50)', { type: 'integer' }), q('offset', 'Rows to skip', { type: 'integer' })];
  const std = { 401: err, 403: err, 429: err };
  const op = (summary, scope, extra) => ({ summary, description: `Permission: \`${scope}\``, security: [{ apiKey: [] }], ...extra });
  return {
    openapi: '3.1.0',
    info: { title: 'KUWEZESHANA API', version: pkg.version, description: 'Read borrowers, loans and repayments, record repayments and add prospects. Create an API key in Admin portal → Integrations and send it as `Authorization: Bearer kw_live_…`. Amounts are whole Tanzanian shillings (TZS).\n\nWebhooks: events ' + EVENTS.map((e) => '`' + e[0] + '`').join(', ') + ' are POSTed as JSON with headers X-Kuwezeshana-Event, X-Kuwezeshana-Timestamp and X-Kuwezeshana-Signature = "sha256=" + HMAC-SHA256(secret, timestamp + "." + body).\n\nMCP: the same key works with the MCP server at ' + server + '/mcp.' },
    servers: [{ url: server + '/api/v1' }],
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'Permissions: ' + SCOPES.map((s) => `${s[0]} (${s[1]})`).join('; ') } },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string' } } },
        Product: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, rate_pct: { type: 'number' }, interest_type: { enum: ['flat', 'reducing'] }, frequency: { enum: ['daily', 'weekly', 'monthly'] }, installments: { type: 'integer' }, fee_pct: { type: 'number' }, penalty_pct: { type: 'number' }, min_amount: { type: 'integer' }, max_amount: { type: 'integer' } } },
        Borrower: { type: 'object', properties: { id: { type: 'integer' }, account_no: { type: 'string', example: 'KUW-000123' }, full_name: { type: 'string' }, phone: { type: 'string', example: '+255713000111' }, email: { type: ['string', 'null'] }, status: { enum: ['active', 'inactive', 'blacklisted'] }, region: { type: ['string', 'null'] }, district: { type: ['string', 'null'] }, documents_verified: { type: 'boolean' }, source: { type: 'string' }, created_at: { type: 'string', format: 'date-time' }, loans: { type: 'array', items: { $ref: '#/components/schemas/Loan' } } } },
        Loan: { type: 'object', properties: { id: { type: 'integer' }, loan_no: { type: 'string', example: 'LN-000045' }, borrower_id: { type: 'integer' }, account_no: { type: 'string' }, borrower: { type: 'string' }, product: { type: 'string' }, principal: { type: 'integer' }, rate_pct: { type: 'number' }, interest_type: { type: 'string' }, frequency: { type: 'string' }, installments: { type: 'integer' }, status: { enum: ['pending', 'approved', 'rejected', 'active', 'paid', 'defaulted', 'written_off'] }, total_due: { type: 'integer' }, paid: { type: 'integer' }, balance: { type: 'integer' }, arrears: { type: 'integer' }, days_late: { type: 'integer' }, next_due: { type: ['string', 'null'], format: 'date' }, next_amount: { type: 'integer' }, applied_at: { type: 'string', format: 'date-time' }, disbursed_at: { type: ['string', 'null'], format: 'date-time' }, schedule: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, due_date: { type: 'string', format: 'date' }, principal: { type: 'integer' }, interest: { type: 'integer' }, total: { type: 'integer' }, paid: { type: 'integer' } } } } } },
        Payment: { type: 'object', properties: { id: { type: 'integer' }, receipt_no: { type: 'string', example: 'RC-000301' }, loan_no: { type: 'string' }, account_no: { type: 'string' }, borrower: { type: 'string' }, amount: { type: 'integer' }, channel: { enum: ['cash', 'mobile', 'bank'] }, reference: { type: ['string', 'null'] }, paid_on: { type: 'string', format: 'date' }, status: { enum: ['posted', 'reversal_requested', 'reversed'] }, recorded_at: { type: 'string', format: 'date-time' } } },
        NewPayment: { type: 'object', required: ['amount', 'channel', 'reference'], properties: { loan_no: { type: 'string', description: 'Loan number (or give loan_id)' }, loan_id: { type: 'integer' }, amount: { type: 'integer', minimum: 1 }, channel: { type: 'string', description: 'mobile (or mpesa, mixx, airtel, halopesa) or bank' }, reference: { type: 'string', description: 'Transaction ID from the mobile money or bank statement. Sending the same reference again returns the first receipt (safe to retry).' }, paid_on: { type: 'string', format: 'date' } } },
        Receipt: { type: 'object', properties: { receipt_no: { type: 'string' }, balance: { type: 'integer' }, loan_status: { type: 'string' }, duplicate: { type: 'boolean' } } },
        Summary: { type: 'object', properties: { as_of: { type: 'string', format: 'date-time' }, currency: { const: 'TZS' }, outstanding_balance: { type: 'integer' }, active_loans: { type: 'integer' }, arrears: { type: 'integer' }, loans_in_arrears: { type: 'integer' }, par30_balance: { type: 'integer' }, par30_pct: { type: 'number' }, collected_this_month: { type: 'integer' }, payments_this_month: { type: 'integer' }, pending_applications: { type: 'integer' }, borrowers: { type: 'integer' } } },
        NewLead: { type: 'object', required: ['full_name'], properties: { full_name: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, business: { type: 'string' }, location: { type: 'string' }, source: { type: 'string' }, interest: { type: 'string' }, amount_wanted: { type: 'integer' } } },
      },
    },
    paths: {
      '/me': { get: { summary: 'Which key is this and what may it do', security: [{ apiKey: [] }], responses: { 200: { description: 'OK' }, ...std } } },
      '/products': { get: op('Loan products', 'products:read', { responses: { 200: list('Product'), ...std } }) },
      '/borrowers': { get: op('List or search borrowers', 'borrowers:read', { parameters: [q('q', 'Name, account number or phone'), q('status', 'active, inactive or blacklisted'), ...page], responses: { 200: list('Borrower'), ...std } }) },
      '/borrowers/{id}': { get: op('One borrower (by id or account number), with loans if the key has loans:read', 'borrowers:read', { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: one('Borrower'), 404: err, ...std } }) },
      '/loans': { get: op('List loans', 'loans:read', { parameters: [q('status', 'pending, approved, active, paid, defaulted, …'), q('account_no', 'Borrower account number'), q('borrower_id', 'Borrower id', { type: 'integer' }), q('late', 'true = only loans in arrears'), ...page], responses: { 200: list('Loan'), ...std } }) },
      '/loans/{id}': { get: op('One loan (by id or loan number) with its repayment schedule', 'loans:read', { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: one('Loan'), 404: err, ...std } }) },
      '/payments': {
        get: op('List repayments', 'payments:read', { parameters: [q('from', 'From date (YYYY-MM-DD)'), q('to', 'To date (YYYY-MM-DD)'), q('loan_no', 'Loan number'), q('reference', 'Transaction reference'), ...page], responses: { 200: list('Payment'), ...std } }),
        post: op('Record a repayment (mobile money or bank)', 'payments:write', { requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/NewPayment' } } } }, responses: { 201: one('Receipt'), 200: one('Receipt'), 400: err, 404: err, ...std } }),
      },
      '/reports/summary': { get: op('Business summary: portfolio, arrears, PAR30 and this month\'s collections', 'reports:read', { responses: { 200: one('Summary'), ...std } }) },
      '/leads': { post: op('Add a prospect to the CRM', 'leads:write', { requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/NewLead' } } } }, responses: { 201: { description: 'Created' }, 200: { description: 'Already an open prospect' }, 400: err, ...std } }) },
    },
  };
}

module.exports = r;
