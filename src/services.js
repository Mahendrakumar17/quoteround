import { db, rid, slugify } from './db.js';

export const BASE = () => (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
export const publicUrl = (r) => `${BASE()}/r/${r.slug}`;
export const editUrl = (r) => `${BASE()}/rfq/${r.id}`;

/* ---------- email (no AI; Resend if configured, otherwise an in-app outbox) ---------- */
export async function sendMail(userId, to, subject, body) {
  const row = db.prepare('INSERT INTO outbox(user_id,to_email,subject,body) VALUES(?,?,?,?)').run(userId, to, subject, body);
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM || 'QuoteRound <onboarding@resend.dev>', to: [to], subject, text: body })
    });
    db.prepare('UPDATE outbox SET status=? WHERE id=?').run(res.ok ? 'sent' : 'failed', row.lastInsertRowid);
  } catch {
    db.prepare('UPDATE outbox SET status=? WHERE id=?').run('failed', row.lastInsertRowid);
  }
}

const money = (n, cur) => `${cur === 'INR' ? '₹' : cur + ' '}${Number(n).toLocaleString('en-IN')}`;

/* ---------- RFQs ---------- */
export function getRfq(id, userId) {
  const r = db.prepare('SELECT * FROM rfqs WHERE id=? AND user_id=?').get(id, userId);
  if (r) r.questions = JSON.parse(r.questions || '[]');
  return r;
}
export function getRfqBySlug(slug) {
  const r = db.prepare('SELECT * FROM rfqs WHERE slug=?').get(slug);
  if (r) r.questions = JSON.parse(r.questions || '[]');
  return r;
}
export const listRfqs = (userId, status) =>
  db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM quotes q WHERE q.rfq_id=r.id) AS quote_count,
      (SELECT COUNT(*) FROM vendors v WHERE v.rfq_id=r.id) AS invited_count
    FROM rfqs r WHERE user_id=? ${status ? 'AND status=?' : ''} ORDER BY id DESC`).all(...(status ? [userId, status] : [userId]));

const normDeadline = (d) => {
  const t = new Date(d);
  if (isNaN(t)) throw new Error('deadline must be a valid date, e.g. 2026-01-05 or 2026-01-05T18:00');
  return d.length <= 10 ? d + 'T23:59' : d.slice(0, 16);
};

export function createRfq(userId, p) {
  const r = db.prepare(`INSERT INTO rfqs(user_id,slug,title,description,quantity,unit,budget_per_unit,currency,deadline,delivery_by,delivery_city,questions)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(userId, slugify(p.title), p.title, p.description || '', p.quantity ?? null,
    p.unit || 'units', p.budget_per_unit ?? null, p.currency || 'INR', normDeadline(p.deadline),
    p.delivery_by || null, p.delivery_city || null, JSON.stringify(p.questions || []));
  const rfq = getRfq(r.lastInsertRowid, userId);
  if (p.vendors?.length) inviteVendors(userId, rfq.id, p.vendors);
  return rfq;
}

export function updateRfq(userId, id, p) {
  const r = getRfq(id, userId);
  if (!r) throw new Error('RFQ not found');
  const m = { ...r, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) };
  db.prepare(`UPDATE rfqs SET title=?,description=?,quantity=?,unit=?,budget_per_unit=?,currency=?,deadline=?,delivery_by=?,delivery_city=?,questions=? WHERE id=?`)
    .run(m.title, m.description, m.quantity, m.unit, m.budget_per_unit, m.currency, normDeadline(m.deadline),
      m.delivery_by, m.delivery_city, JSON.stringify(m.questions || []), id);
  return getRfq(id, userId);
}

/* ---------- vendors ---------- */
export function inviteVendors(userId, rfqId, vendors) {
  const rfq = getRfq(rfqId, userId);
  if (!rfq) throw new Error('RFQ not found');
  const out = [];
  for (const v of vendors) {
    const email = v.email.toLowerCase().trim();
    let row = db.prepare('SELECT * FROM vendors WHERE rfq_id=? AND email=?').get(rfqId, email);
    if (!row) {
      const r = db.prepare('INSERT INTO vendors(rfq_id,name,email,token) VALUES(?,?,?,?)').run(rfqId, v.name || null, email, rid(10));
      row = db.prepare('SELECT * FROM vendors WHERE id=?').get(r.lastInsertRowid);
      const link = `${publicUrl(rfq)}?v=${row.token}`;
      sendMail(userId, email, `Request for quote: ${rfq.title}`,
        `Hi ${v.name || 'there'},\n\nWe'd like a quote for: ${rfq.title}\n\n${rfq.description}\n\n` +
        `${rfq.quantity ? `Quantity: ${rfq.quantity} ${rfq.unit}\n` : ''}${rfq.delivery_city ? `Deliver to: ${rfq.delivery_city}\n` : ''}` +
        `Please reply before ${rfq.deadline.replace('T', ' ')} using this link (no signup needed):\n${link}\n\nThanks!`);
    }
    out.push({ name: row.name, email: row.email, link: `${publicUrl(rfq)}?v=${row.token}` });
  }
  return out;
}

/* ---------- quotes ---------- */
export function submitQuote(rfq, vendorToken, f) {
  if (rfq.status !== 'open') throw new Error('This request is closed and no longer accepts quotes.');
  if (new Date(rfq.deadline) < new Date()) throw new Error('The deadline for this request has passed.');
  const price = Number(f.unit_price);
  if (!(price > 0)) throw new Error('Please enter a valid price per unit.');
  const email = String(f.vendor_email || '').toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Please enter a valid email.');
  if (!f.vendor_name?.trim()) throw new Error('Please enter your company name.');
  const answers = rfq.questions.map((q, i) => ({ q, a: String(f['answer_' + i] || '').slice(0, 500) }));
  db.prepare(`INSERT INTO quotes(rfq_id,vendor_name,vendor_email,unit_price,lead_time_days,notes,answers)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(rfq_id,vendor_email) DO UPDATE SET vendor_name=excluded.vendor_name,
    unit_price=excluded.unit_price, lead_time_days=excluded.lead_time_days, notes=excluded.notes,
    answers=excluded.answers, updated_at=CURRENT_TIMESTAMP`)
    .run(rfq.id, f.vendor_name.trim().slice(0, 100), email, price, f.lead_time_days ? parseInt(f.lead_time_days) : null,
      String(f.notes || '').slice(0, 1000), JSON.stringify(answers));
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(rfq.user_id);
  sendMail(owner.id, owner.email, `New quote on "${rfq.title}"`,
    `${f.vendor_name} quoted ${money(price, rfq.currency)} per ${rfq.unit.replace(/s$/, '')}.\nOpen: ${editUrl(rfq)}`);
}

/** Structured comparison. Pure arithmetic: Claude (on the buyer's own plan) does the judging. */
export function getQuotes(userId, rfqId) {
  const rfq = getRfq(rfqId, userId);
  if (!rfq) throw new Error('RFQ not found');
  const qs = db.prepare('SELECT * FROM quotes WHERE rfq_id=?').all(rfqId).map((q) => ({
    quote_id: q.id, vendor: q.vendor_name, email: q.vendor_email, unit_price: q.unit_price,
    total: rfq.quantity ? q.unit_price * rfq.quantity : null, lead_time_days: q.lead_time_days,
    vs_budget_pct: rfq.budget_per_unit ? Math.round((q.unit_price / rfq.budget_per_unit - 1) * 1000) / 10 : null,
    notes: q.notes, answers: JSON.parse(q.answers || '[]'), submitted: q.updated_at
  }));
  const lowest = qs.length ? Math.min(...qs.map((q) => q.unit_price)) : null;
  const fastest = qs.length ? Math.min(...qs.filter((q) => q.lead_time_days != null).map((q) => q.lead_time_days)) : null;
  qs.forEach((q) => { q.is_lowest_price = q.unit_price === lowest; q.is_fastest = q.lead_time_days === fastest; });
  qs.sort((a, b) => a.unit_price - b.unit_price);
  const quotedEmails = new Set(qs.map((q) => q.email));
  const pending = db.prepare('SELECT name,email FROM vendors WHERE rfq_id=?').all(rfqId).filter((v) => !quotedEmails.has(v.email));
  return { rfq, quotes: qs, awaiting_reply: pending };
}

export function closeRfq(userId, rfqId, awardQuoteId, message) {
  const rfq = getRfq(rfqId, userId);
  if (!rfq) throw new Error('RFQ not found');
  if (awardQuoteId) {
    const q = db.prepare('SELECT * FROM quotes WHERE id=? AND rfq_id=?').get(awardQuoteId, rfqId);
    if (!q) throw new Error('Quote not found on this RFQ');
    db.prepare("UPDATE rfqs SET status='awarded', awarded_quote_id=? WHERE id=?").run(awardQuoteId, rfqId);
    sendMail(userId, q.vendor_email, `You won: ${rfq.title}`, message || `Good news! We'd like to go ahead with your quote of ${money(q.unit_price, rfq.currency)} per unit for "${rfq.title}". We'll be in touch shortly.`);
    for (const o of db.prepare('SELECT * FROM quotes WHERE rfq_id=? AND id!=?').all(rfqId, awardQuoteId))
      sendMail(userId, o.vendor_email, `Update on: ${rfq.title}`, `Thank you for quoting. We've decided to go with another vendor this time. We appreciate your time.`);
  } else {
    db.prepare("UPDATE rfqs SET status='closed' WHERE id=?").run(rfqId);
  }
  return getRfq(rfqId, userId);
}

/* ---------- background job: keeps working after the chat ends ---------- */
export function tick() {
  const now = new Date();
  const open = db.prepare("SELECT * FROM rfqs WHERE status='open'").all();
  for (const r of open) {
    const dl = new Date(r.deadline);
    const owner = db.prepare('SELECT * FROM users WHERE id=?').get(r.user_id);
    if (dl <= now) {
      db.prepare("UPDATE rfqs SET status='closed' WHERE id=?").run(r.id);
      const n = db.prepare('SELECT COUNT(*) c FROM quotes WHERE rfq_id=?').get(r.id).c;
      sendMail(owner.id, owner.email, `Closed: ${r.title}`,
        `The deadline passed. You received ${n} quote(s). Ask Claude: "compare the quotes for RFQ #${r.id}".\n${editUrl(r)}`);
      continue;
    }
    if (dl - now < 24 * 3600e3) {
      const quoted = new Set(db.prepare('SELECT vendor_email e FROM quotes WHERE rfq_id=?').all(r.id).map((x) => x.e));
      for (const v of db.prepare('SELECT * FROM vendors WHERE rfq_id=?').all(r.id)) {
        if (quoted.has(v.email)) continue;
        if (v.last_reminder_at && now - new Date(v.last_reminder_at + 'Z') < 20 * 3600e3) continue;
        db.prepare('UPDATE vendors SET last_reminder_at=CURRENT_TIMESTAMP WHERE id=?').run(v.id);
        sendMail(owner.id, v.email, `Reminder: quote due ${r.deadline.replace('T', ' ')} – ${r.title}`,
          `Hi ${v.name || 'there'},\n\nA quick reminder that we're still waiting for your quote.\n${publicUrl(r)}?v=${v.token}\n\nThanks!`);
      }
    }
  }
}
