import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import * as S from './services.js';
import { db } from './db.js';

const vendorSchema = z.object({ name: z.string().optional(), email: z.string().email() });
const ok = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: 'Error: ' + e.message }] });
const wrap = (fn) => async (args) => { try { return ok(fn(args)); } catch (e) { return fail(e); } };

const summarize = (r) => ({
  id: r.id, title: r.title, status: r.status, quantity: r.quantity, unit: r.unit,
  budget_per_unit: r.budget_per_unit, currency: r.currency, deadline: r.deadline,
  delivery_by: r.delivery_by, delivery_city: r.delivery_city, questions: r.questions,
  vendor_link: S.publicUrl(r), edit_in_app: S.editUrl(r),
  ...(r.quote_count !== undefined && { quotes_received: r.quote_count, vendors_invited: r.invited_count })
});

function buildServer(user) {
  const s = new McpServer({ name: 'quoteround', version: '1.0.0' }, {
    instructions:
      'QuoteRound collects and compares vendor quotes for a buyer. Typical flow: (1) turn the buyer\'s messy request into a clear RFQ with create_rfq, ' +
      '(2) tell them the vendor_link to share and the edit_in_app link to tweak it, optionally invite_vendors by email, ' +
      '(3) later use get_quotes to compare and recommend, then close_rfq (optionally awarding a quote). ' +
      'Ask for a deadline if the user did not give one. Never invent vendor emails.'
  });

  s.registerTool('create_rfq', {
    title: 'Create a request for quote',
    description: 'Create a public RFQ page that vendors can answer without an account. Write a clear, specific description (materials, sizes, finish, delivery, payment terms) and 2-4 pointed questions for vendors. Returns the vendor_link to share and an edit link for the buyer.',
    inputSchema: {
      title: z.string().describe('Short title, e.g. "200 branded hoodies for offsite"'),
      description: z.string().describe('Full spec for vendors, plain text'),
      quantity: z.number().optional(),
      unit: z.string().optional().describe('e.g. pieces, seats, kg'),
      budget_per_unit: z.number().optional().describe('Internal target; NOT shown to vendors'),
      currency: z.string().optional().describe('ISO code, default INR'),
      deadline: z.string().describe('When quotes are due, ISO format e.g. 2026-01-05 or 2026-01-05T18:00'),
      delivery_by: z.string().optional().describe('Required delivery date, YYYY-MM-DD'),
      delivery_city: z.string().optional(),
      questions: z.array(z.string()).optional().describe('Extra questions each vendor must answer'),
      vendors: z.array(vendorSchema).optional().describe('Vendors to email the link to immediately')
    }
  }, wrap((a) => {
    const r = S.createRfq(user.id, a);
    return { message: 'RFQ created. Share vendor_link with vendors. The buyer can edit it in the app.', ...summarize(r) };
  }));

  s.registerTool('list_rfqs', {
    title: 'List RFQs',
    description: 'List the buyer\'s RFQs with status and how many quotes have arrived.',
    inputSchema: { status: z.enum(['open', 'closed', 'awarded']).optional() },
    annotations: { readOnlyHint: true }
  }, wrap(({ status }) => S.listRfqs(user.id, status).map(summarize)));

  s.registerTool('get_rfq', {
    title: 'Get one RFQ', description: 'Full details of one RFQ.',
    inputSchema: { rfq_id: z.number() }, annotations: { readOnlyHint: true }
  }, wrap(({ rfq_id }) => { const r = S.getRfq(rfq_id, user.id); if (!r) throw new Error('RFQ not found'); return { ...summarize(r), description: r.description }; }));

  s.registerTool('update_rfq', {
    title: 'Update an RFQ', description: 'Change any field of an RFQ (e.g. extend the deadline). Only pass fields to change.',
    inputSchema: {
      rfq_id: z.number(), title: z.string().optional(), description: z.string().optional(), quantity: z.number().optional(),
      unit: z.string().optional(), budget_per_unit: z.number().optional(), deadline: z.string().optional(),
      delivery_by: z.string().optional(), delivery_city: z.string().optional(), questions: z.array(z.string()).optional()
    }
  }, wrap(({ rfq_id, ...p }) => summarize(S.updateRfq(user.id, rfq_id, p))));

  s.registerTool('invite_vendors', {
    title: 'Invite vendors by email',
    description: 'Email each vendor a personal link to the RFQ. QuoteRound sends automatic reminders to vendors who have not replied within 24h of the deadline.',
    inputSchema: { rfq_id: z.number(), vendors: z.array(vendorSchema).min(1) }
  }, wrap(({ rfq_id, vendors }) => ({ invited: S.inviteVendors(user.id, rfq_id, vendors) })));

  s.registerTool('get_quotes', {
    title: 'Get and compare quotes',
    description: 'Returns every quote received for an RFQ with totals, % vs budget, lowest/fastest flags, vendor answers, and which invited vendors have not replied. Use this to compare options and recommend one; include trade-offs (price vs lead time vs notes).',
    inputSchema: { rfq_id: z.number() }, annotations: { readOnlyHint: true }
  }, wrap(({ rfq_id }) => { const { rfq, quotes, awaiting_reply } = S.getQuotes(user.id, rfq_id); return { rfq: summarize(rfq), quotes, awaiting_reply }; }));

  s.registerTool('close_rfq', {
    title: 'Close an RFQ / award a quote',
    description: 'Close the RFQ. If award_quote_id is given, mark it the winner and email the winner and politely notify the others. Confirm with the buyer before awarding.',
    inputSchema: { rfq_id: z.number(), award_quote_id: z.number().optional(), message_to_winner: z.string().optional() },
    annotations: { destructiveHint: true }
  }, wrap(({ rfq_id, award_quote_id, message_to_winner }) => summarize(S.closeRfq(user.id, rfq_id, award_quote_id, message_to_winner))));

  return s;
}

/** POST /mcp/:key  – stateless Streamable HTTP. The key in the URL identifies the buyer. */
export async function mcpHandler(req, res) {
  const user = db.prepare('SELECT * FROM users WHERE mcp_key=?').get(req.params.key);
  if (!user) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Invalid connector key' }, id: null });
  if (req.method !== 'POST')
    return res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  const server = buildServer(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
