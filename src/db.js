import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const file = process.env.DB_PATH || './data/quoteround.db';
fs.mkdirSync(path.dirname(file), { recursive: true });
export const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, pass_hash TEXT NOT NULL,
  mcp_key TEXT UNIQUE NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS rfqs(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL, description TEXT DEFAULT '', quantity REAL, unit TEXT DEFAULT 'units',
  budget_per_unit REAL, currency TEXT DEFAULT 'INR', deadline TEXT NOT NULL, delivery_by TEXT,
  delivery_city TEXT, questions TEXT DEFAULT '[]', status TEXT DEFAULT 'open',
  awarded_quote_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS vendors(
  id INTEGER PRIMARY KEY, rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  name TEXT, email TEXT NOT NULL, token TEXT UNIQUE NOT NULL, last_reminder_at TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(rfq_id, email));
CREATE TABLE IF NOT EXISTS quotes(
  id INTEGER PRIMARY KEY, rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  vendor_name TEXT NOT NULL, vendor_email TEXT NOT NULL, unit_price REAL NOT NULL,
  lead_time_days INTEGER, notes TEXT DEFAULT '', answers TEXT DEFAULT '[]',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(rfq_id, vendor_email));
CREATE TABLE IF NOT EXISTS outbox(
  id INTEGER PRIMARY KEY, user_id INTEGER, to_email TEXT, subject TEXT, body TEXT,
  status TEXT DEFAULT 'queued', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`);

export const rid = (n = 16) => crypto.randomBytes(n).toString('hex');

export function hashPw(pw, salt = rid(8)) {
  return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
}
export function checkPw(pw, stored) {
  const [salt] = stored.split(':');
  const a = Buffer.from(hashPw(pw, salt));
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createUser(email, name, pw, mcpKey) {
  const r = db.prepare('INSERT INTO users(email,name,pass_hash,mcp_key) VALUES(?,?,?,?)')
    .run(email.toLowerCase().trim(), name, hashPw(pw), mcpKey || 'qr_' + rid(20));
  return db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
}

export function rotateMcpKey(userId) {
  const key = 'qr_' + rid(20);
  db.prepare('UPDATE users SET mcp_key=? WHERE id=?').run(key, userId);
  return key;
}

export const slugify = (t) =>
  (t || 'rfq').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + rid(3);

export function seedDemo() {
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get('demo@quoteround.app')) return;
  const u = createUser('demo@quoteround.app', 'Demo Buyer', 'demo1234', process.env.DEMO_MCP_KEY);
  const deadline = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 16);
  const r = db.prepare(`INSERT INTO rfqs(user_id,slug,title,description,quantity,unit,budget_per_unit,currency,deadline,delivery_by,delivery_city,questions)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(u.id, slugify('sample hoodies'),
    '[Sample] 200 branded hoodies for team offsite',
    'Unisex heavyweight cotton hoodies, 320 GSM, front chest logo embroidery (single colour). Sizes S-XXL split provided after award.',
    200, 'pieces', 800, 'INR', deadline, new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10), 'Hyderabad',
    JSON.stringify(['Is embroidery included in the price?', 'Can you share a fabric sample before bulk order?']));
  const ins = db.prepare('INSERT INTO quotes(rfq_id,vendor_name,vendor_email,unit_price,lead_time_days,notes) VALUES(?,?,?,?,?,?)');
  ins.run(r.lastInsertRowid, 'Threadworks Apparel', 'sales@threadworks.example', 765, 18, 'Embroidery included. Sample in 3 days.');
  ins.run(r.lastInsertRowid, 'Charminar Merch Co.', 'hello@charminarmerch.example', 720, 28, 'Embroidery +Rs 40/pc. No sample.');
  ins.run(r.lastInsertRowid, 'PrintPundit', 'quotes@printpundit.example', 840, 12, 'Express slot available. Free delivery.');
}
