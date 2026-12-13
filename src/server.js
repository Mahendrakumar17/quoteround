import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import { db, createUser, checkPw, seedDemo, rid, rotateMcpKey } from './db.js';
import * as S from './services.js';
import * as V from './views.js';
import { mcpHandler } from './mcp.js';

const app = express();
app.set('trust proxy', 1);
const SECRET = process.env.SESSION_SECRET || rid(32);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

// Learn our public URL from the first request when BASE_URL is not configured.
app.use((req, _res, next) => { if (!process.env.BASE_URL) process.env.BASE_URL = `${req.protocol}://${req.get('host')}`; next(); });

/* ---- sessions: HMAC-signed user id in a cookie ---- */
const sign = (id) => `${id}.${crypto.createHmac('sha256', SECRET).update(String(id)).digest('hex')}`;
const unsign = (v = '') => { const [id, sig] = v.split('.'); return sig && sign(id) === v ? Number(id) : null; };
const login = (res, u) => res.cookie('qr', sign(u.id), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 864e5 });
const auth = (req, res, next) => {
  const id = unsign(req.cookies.qr);
  req.user = id ? db.prepare('SELECT * FROM users WHERE id=?').get(id) : null;
  req.user ? next() : res.redirect('/login');
};

/* ---- MCP (Claude connects here) ---- */
app.all('/mcp/:key', (req, res) => mcpHandler(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.status(500).json({ error: 'internal' }); }));

app.get('/health', (_q, r) => r.json({ ok: true }));

/* ---- auth pages ---- */
app.get('/login', (_q, r) => r.send(V.loginPage()));
app.post('/login', (q, r) => {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(q.body.email || '').toLowerCase().trim());
  if (!u || !checkPw(String(q.body.password || ''), u.pass_hash)) return r.status(401).send(V.loginPage('Wrong email or password.'));
  login(r, u); r.redirect('/');
});
app.get('/signup', (_q, r) => r.send(V.signupPage()));
app.post('/signup', (q, r) => {
  const { name, email, password } = q.body;
  if (!email || !password || password.length < 8) return r.status(400).send(V.signupPage('Use a valid email and a password of 8+ characters.'));
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase().trim())) return r.status(400).send(V.signupPage('That email is already registered.'));
  login(r, createUser(email, name, password)); r.redirect('/connect');
});
app.get('/logout', (_q, r) => { r.clearCookie('qr'); r.redirect('/login'); });

/* ---- buyer app ---- */
app.get('/', auth, (q, r) => r.send(V.dashboard(q.user, S.listRfqs(q.user.id))));
app.get('/connect', auth, (q, r) => r.send(V.connectPage(q.user, `${S.BASE()}/mcp/${q.user.mcp_key}`, q.query.rotated ? 'Connector key rotated. Previous links no longer work.' : null)));
app.post('/connect/rotate', auth, (q, r) => { rotateMcpKey(q.user.id); r.redirect('/connect?rotated=1'); });
app.get('/outbox', auth, (q, r) => r.send(V.outboxPage(q.user, db.prepare('SELECT * FROM outbox WHERE user_id=? ORDER BY id DESC LIMIT 100').all(q.user.id))));

const parseForm = (b) => ({
  title: String(b.title || '').trim(), description: b.description || '',
  quantity: b.quantity ? Number(b.quantity) : null, unit: b.unit || 'units',
  budget_per_unit: b.budget_per_unit ? Number(b.budget_per_unit) : null, currency: (b.currency || 'INR').toUpperCase(),
  deadline: b.deadline, delivery_by: b.delivery_by || null, delivery_city: b.delivery_city || null,
  questions: String(b.questions || '').split('\n').map((s) => s.trim()).filter(Boolean)
});

app.get('/rfq/new', auth, (q, r) => r.send(V.rfqForm(q.user)));
app.post('/rfq', auth, (q, r) => {
  try { const rfq = S.createRfq(q.user.id, parseForm(q.body)); r.redirect('/rfq/' + rfq.id); }
  catch (e) { r.status(400).send(V.rfqForm(q.user, parseForm(q.body), e.message)); }
});
const detail = (q, r, error, good) => {
  try { r.send(V.rfqDetail(q.user, S.getQuotes(q.user.id, Number(q.params.id)), S.BASE(), error, good)); }
  catch { r.status(404).send(V.page('Not found', '<div class="card">RFQ not found.</div>', q.user)); }
};
app.get('/rfq/:id', auth, (q, r) => detail(q, r, null, q.query.saved ? 'Saved.' : q.query.invited ? 'Invites sent.' : null));
app.get('/rfq/:id/edit', auth, (q, r) => {
  const rfq = S.getRfq(Number(q.params.id), q.user.id);
  rfq ? r.send(V.rfqForm(q.user, rfq)) : r.sendStatus(404);
});
app.post('/rfq/:id', auth, (q, r) => {
  try { S.updateRfq(q.user.id, Number(q.params.id), parseForm(q.body)); r.redirect(`/rfq/${q.params.id}?saved=1`); }
  catch (e) { r.status(400).send(V.rfqForm(q.user, { ...parseForm(q.body), id: q.params.id }, e.message)); }
});
app.post('/rfq/:id/close', auth, (q, r) => { try { S.closeRfq(q.user.id, Number(q.params.id)); r.redirect('/rfq/' + q.params.id); } catch { r.sendStatus(404); } });
app.post('/rfq/:id/award/:qid', auth, (q, r) => { try { S.closeRfq(q.user.id, Number(q.params.id), Number(q.params.qid)); r.redirect('/rfq/' + q.params.id); } catch (e) { detail(q, r, e.message); } });
app.post('/rfq/:id/invite', auth, (q, r) => {
  const vendors = String(q.body.vendors || '').split('\n').map((l) => l.split(',').map((s) => s.trim())).filter((p) => p.length >= 2 && /@/.test(p[1])).map(([name, email]) => ({ name, email }));
  if (!vendors.length) return detail(q, r, 'Use one vendor per line: Name, email');
  try { S.inviteVendors(q.user.id, Number(q.params.id), vendors); r.redirect(`/rfq/${q.params.id}?invited=1`); } catch (e) { detail(q, r, e.message); }
});

/* ---- public vendor page: no account, no Claude ---- */
const vendorFor = (rfq, token) => (token ? db.prepare('SELECT * FROM vendors WHERE token=? AND rfq_id=?').get(token, rfq.id) : null);
app.get('/r/:slug', (q, r) => {
  const rfq = S.getRfqBySlug(q.params.slug);
  rfq ? r.send(V.vendorPage(rfq, vendorFor(rfq, q.query.v))) : r.status(404).send(V.page('Not found', '<div class="card">This request does not exist.</div>'));
});
const hits = new Map();
app.post('/r/:slug', (q, r) => {
  const rfq = S.getRfqBySlug(q.params.slug);
  if (!rfq) return r.sendStatus(404);
  const k = q.ip, n = (hits.get(k) || 0) + 1; hits.set(k, n); setTimeout(() => hits.delete(k), 6e4).unref();
  const v = vendorFor(rfq, q.query.v);
  if (n > 20) return r.status(429).send(V.vendorPage(rfq, v, 'Too many attempts. Try again in a minute.', false, q.body));
  try { S.submitQuote(rfq, v?.token, q.body); r.send(V.vendorPage(rfq, v, null, true)); }
  catch (e) { r.status(400).send(V.vendorPage(rfq, v, e.message, false, q.body)); }
});

seedDemo();
S.tick();
setInterval(() => { try { S.tick(); } catch (e) { console.error('tick', e); } }, 60_000).unref();
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`QuoteRound on :${port}`));
