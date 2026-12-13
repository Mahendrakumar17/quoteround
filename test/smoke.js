// End-to-end smoke test: MCP client (like Claude) -> app -> vendor form -> compare -> award.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const BASE = process.env.BASE || 'http://localhost:3111', KEY = process.env.KEY || 'qr_demo_test';
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } console.log('ok  ', m); };
const call = async (c, name, args) => JSON.parse((await c.callTool({ name, arguments: args })).content[0].text);

const c = new Client({ name: 'smoke', version: '1' });
await c.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/${KEY}`)));
const tools = (await c.listTools()).tools.map((t) => t.name);
assert(tools.length === 7, 'lists 7 tools: ' + tools.join(','));

const dl = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const rfq = await call(c, 'create_rfq', { title: 'Smoke: 50 laptops', description: '14" i5, 16GB, 512GB', quantity: 50, unit: 'pieces',
  budget_per_unit: 60000, deadline: dl, questions: ['Warranty length?'], vendors: [{ name: 'Acme', email: 'acme@example.com' }] });
assert(rfq.id && rfq.vendor_link.includes('/r/'), 'create_rfq returns link ' + rfq.vendor_link);

const page = await (await fetch(rfq.vendor_link)).text();
assert(page.includes('Smoke: 50 laptops') && !page.includes('60,000'), 'public page renders and hides private budget');

const slugPath = new URL(rfq.vendor_link).pathname;
for (const [n, p, d] of [['Acme', 58000, 10], ['Zed', 55000, 20]]) {
  const r = await fetch(BASE + slugPath, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ vendor_name: n, vendor_email: n.toLowerCase() + '@example.com', unit_price: p, lead_time_days: d, answer_0: '3 years' }) });
  assert((await r.text()).includes('Your quote was sent'), `vendor ${n} submitted`);
}
const q = await call(c, 'get_quotes', { rfq_id: rfq.id });
assert(q.quotes.length === 2 && q.quotes[0].vendor === 'Zed' && q.quotes[0].is_lowest_price && q.quotes[1].is_fastest, 'get_quotes ranks, flags lowest/fastest');
assert(q.quotes[0].vs_budget_pct === -8.3, 'vs budget computed: ' + q.quotes[0].vs_budget_pct + '%');

await call(c, 'update_rfq', { rfq_id: rfq.id, deadline: dl + 'T18:00' });
const award = await call(c, 'close_rfq', { rfq_id: rfq.id, award_quote_id: q.quotes[1].quote_id });
assert(award.status === 'awarded', 'award works');
const late = await fetch(BASE + slugPath, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ vendor_name: 'L', vendor_email: 'l@x.com', unit_price: 1 }) });
assert((await late.text()).includes('closed'), 'closed RFQ rejects new quotes');

const bad = await fetch(`${BASE}/mcp/wrong`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
assert(bad.status === 401, 'bad key rejected');
await c.close();

const loginRes = await fetch(`${BASE}/login`, {
  method: 'POST', redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ email: 'demo@quoteround.app', password: 'demo1234' })
});
const cookie = loginRes.headers.get('set-cookie')?.split(';')[0];
assert(loginRes.status === 302 && cookie, 'demo login succeeds');

const rotRes = await fetch(`${BASE}/connect/rotate`, { method: 'POST', redirect: 'manual', headers: { cookie } });
assert(rotRes.status === 302, 'rotate key redirects');
const connectHtml = await (await fetch(`${BASE}/connect?rotated=1`, { headers: { cookie } })).text();
const newUrl = connectHtml.match(/<code>([^<]+)<\/code>/)?.[1];
assert(newUrl && newUrl.includes('/mcp/qr_') && !newUrl.endsWith('/' + KEY), 'new rotated connector URL shown');

const oldRes = await fetch(`${BASE}/mcp/${KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
assert(oldRes.status === 401, 'old key rejected after rotation');

const c2 = new Client({ name: 'smoke2', version: '1' });
await c2.connect(new StreamableHTTPClientTransport(new URL(newUrl)));
assert((await c2.listTools()).tools.length === 7, 'rotated key connects to MCP');
await c2.close(); console.log('\nALL PASSED');
