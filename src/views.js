export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const inr = (n, cur = 'INR') => (n == null ? '–' : (cur === 'INR' ? '₹' : cur + ' ') + Number(n).toLocaleString('en-IN'));

const css = `
:root{--bg:#f6f7fb;--card:#fff;--ink:#14161f;--mut:#667085;--line:#e4e7ee;--brand:#4f46e5;--ok:#12805c;--warn:#b54708;--bad:#b42318}
@media(prefers-color-scheme:dark){:root{--bg:#0f1117;--card:#181b24;--ink:#eceef4;--mut:#98a2b3;--line:#2a2f3c;--brand:#818cf8;--ok:#4ade80;--warn:#fbbf24;--bad:#f87171}}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
a{color:var(--brand)}header{display:flex;gap:18px;align-items:center;padding:14px 24px;background:var(--card);border-bottom:1px solid var(--line)}
header b{font-size:18px}header a{text-decoration:none;color:var(--mut)}header .sp{flex:1}
main{max-width:980px;margin:28px auto;padding:0 20px}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin-bottom:18px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:16px;margin:0 0 12px}.mut{color:var(--mut)}
label{display:block;font-weight:600;margin:12px 0 4px;font-size:13px}input,textarea,select{width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
textarea{min-height:90px}.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
button,.btn{display:inline-block;background:var(--brand);color:#fff;border:0;border-radius:8px;padding:9px 16px;font:600 14px system-ui;cursor:pointer;text-decoration:none}
.btn.ghost,button.ghost{background:transparent;color:var(--brand);border:1px solid var(--line)}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.pill{display:inline-block;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600;border:1px solid var(--line)}
.pill.open{color:var(--ok)}.pill.closed{color:var(--warn)}.pill.awarded{color:var(--brand)}
.tag{font-size:11px;font-weight:700;padding:1px 7px;border-radius:6px;background:var(--bg);border:1px solid var(--line);margin-left:4px}
.err{background:#fee4e2;color:#912018;padding:10px 12px;border-radius:8px;margin-bottom:14px}.good{background:#dcfae6;color:#085d3a;padding:10px 12px;border-radius:8px;margin-bottom:14px}
code,.copy{font-family:ui-monospace,Menlo,monospace;font-size:13px;background:var(--bg);border:1px solid var(--line);padding:8px 10px;border-radius:8px;display:block;word-break:break-all}
.scroll{overflow-x:auto}.small{font-size:13px}.foot{text-align:center;color:var(--mut);font-size:12px;margin:30px 0}
`;

export const page = (title, body, user) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · QuoteRound</title><style>${css}</style></head><body>
<header><b>🔁 QuoteRound</b>${user ? `<a href="/">RFQs</a><a href="/rfq/new">New RFQ</a><a href="/connect">Connect Claude</a><a href="/outbox">Emails</a><span class="sp"></span><span class="mut small">${esc(user.email)}</span><a href="/logout">Log out</a>` : '<span class="sp"></span>'}</header>
<main>${body}</main></body></html>`;

export const msg = (e, g) => (e ? `<div class="err">${esc(e)}</div>` : '') + (g ? `<div class="good">${esc(g)}</div>` : '');

export const loginPage = (error) => page('Log in', `<div class="card" style="max-width:420px;margin:60px auto">
<h1>QuoteRound</h1><p class="mut">Claude writes the request. We collect the quotes.</p>${msg(error)}
<form method="post" action="/login"><label>Email</label><input name="email" type="email" required value="demo@quoteround.app">
<label>Password</label><input name="password" type="password" required value="demo1234"><p><button>Log in</button></p></form>
<p class="small mut">Reviewer test account is pre-filled. New here? <a href="/signup">Create an account</a>.</p></div>`);

export const signupPage = (error) => page('Sign up', `<div class="card" style="max-width:420px;margin:60px auto"><h1>Create account</h1>${msg(error)}
<form method="post" action="/signup"><label>Name</label><input name="name" required><label>Email</label><input name="email" type="email" required>
<label>Password (8+ chars)</label><input name="password" type="password" minlength="8" required><p><button>Sign up</button></p></form></div>`);

export const dashboard = (user, rfqs) => page('RFQs', `<div style="display:flex;align-items:center"><div><h1>Your requests for quote</h1>
<p class="mut">Created by Claude or by hand. Every vendor link works without an account.</p></div><span style="flex:1"></span><a class="btn" href="/rfq/new">+ New RFQ</a></div>
<div class="card scroll">${rfqs.length ? `<table><tr><th>Request</th><th>Status</th><th>Quotes</th><th>Deadline</th></tr>${rfqs.map((r) => `
<tr><td><a href="/rfq/${r.id}"><b>${esc(r.title)}</b></a><div class="mut small">${r.quantity ? esc(r.quantity + ' ' + r.unit) : ''}${r.delivery_city ? ' · ' + esc(r.delivery_city) : ''}</div></td>
<td><span class="pill ${r.status}">${r.status}</span></td><td>${r.quote_count}${r.invited_count ? ` <span class="mut small">/ ${r.invited_count} invited</span>` : ''}</td><td class="small">${esc(r.deadline.replace('T', ' '))}</td></tr>`).join('')}</table>`
  : `<p class="mut">Nothing yet. Open <a href="/connect">Connect Claude</a>, then ask Claude: <i>"I need 200 hoodies for our offsite by Jan 15, budget ₹800 each."</i></p>`}</div>`, user);

const field = (l, n, v = '', t = 'text', extra = '') => `<div><label>${l}</label><input name="${n}" type="${t}" value="${esc(v)}" ${extra}></div>`;

export const rfqForm = (user, r = {}, error, good) => page(r.id ? 'Edit RFQ' : 'New RFQ', `${msg(error, good)}<div class="card"><h1>${r.id ? 'Edit request' : 'New request'}</h1>
<form method="post" action="${r.id ? '/rfq/' + r.id : '/rfq'}">
<label>Title</label><input name="title" required value="${esc(r.title)}">
<label>Description for vendors</label><textarea name="description" rows="6">${esc(r.description)}</textarea>
<div class="row">${field('Quantity', 'quantity', r.quantity ?? '', 'number', 'step="any"')}${field('Unit', 'unit', r.unit || 'units')}
${field('Your target price / unit (private)', 'budget_per_unit', r.budget_per_unit ?? '', 'number', 'step="any"')}${field('Currency', 'currency', r.currency || 'INR')}</div>
<div class="row">${field('Quotes due by', 'deadline', r.deadline || '', 'datetime-local', 'required')}${field('Deliver by', 'delivery_by', r.delivery_by || '', 'date')}${field('Deliver to (city)', 'delivery_city', r.delivery_city || '')}</div>
<label>Questions each vendor must answer (one per line)</label><textarea name="questions" rows="3">${esc((r.questions || []).join('\n'))}</textarea>
<p><button>${r.id ? 'Save changes' : 'Create RFQ'}</button></p></form></div>`, user);

export const rfqDetail = (user, data, base, error, good) => {
  const { rfq: r, quotes, awaiting_reply } = data;
  const link = `${base}/r/${r.slug}`;
  return page(r.title, `${msg(error, good)}
<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div><h1>${esc(r.title)}</h1>
<span class="pill ${r.status}">${r.status}</span> <span class="mut small">due ${esc(r.deadline.replace('T', ' '))}</span></div></div>
<p>${esc(r.description).replace(/\n/g, '<br>')}</p>
<p class="small mut">${r.quantity ? esc(r.quantity + ' ' + r.unit) + ' · ' : ''}target ${inr(r.budget_per_unit, r.currency)}/unit (private)${r.delivery_by ? ' · deliver by ' + esc(r.delivery_by) : ''}${r.delivery_city ? ' · ' + esc(r.delivery_city) : ''}</p>
<label>Link to share with vendors</label><code>${esc(link)}</code>
<p><a class="btn ghost" href="/rfq/${r.id}/edit">Edit details</a> ${r.status === 'open' ? `<form method="post" action="/rfq/${r.id}/close" style="display:inline"><button class="ghost">Close now</button></form>` : ''}</p></div>
<div class="card scroll"><h2>Quotes (${quotes.length})</h2>${quotes.length ? `<table><tr><th>Vendor</th><th>Per unit</th><th>Total</th><th>vs target</th><th>Lead time</th><th>Notes &amp; answers</th><th></th></tr>${quotes.map((q) => `
<tr><td><b>${esc(q.vendor)}</b><div class="mut small">${esc(q.email)}</div></td>
<td>${inr(q.unit_price, r.currency)}${q.is_lowest_price ? '<span class="tag">LOWEST</span>' : ''}</td><td>${inr(q.total, r.currency)}</td>
<td>${q.vs_budget_pct == null ? '–' : (q.vs_budget_pct > 0 ? '+' : '') + q.vs_budget_pct + '%'}</td>
<td>${q.lead_time_days ?? '–'} d${q.is_fastest ? '<span class="tag">FASTEST</span>' : ''}</td>
<td class="small">${esc(q.notes)}${q.answers.filter((a) => a.a).map((a) => `<div class="mut"><b>${esc(a.q)}</b> ${esc(a.a)}</div>`).join('')}</td>
<td>${r.status === 'awarded' ? (r.awarded_quote_id === q.quote_id ? '<span class="pill awarded">Winner</span>' : '') : `<form method="post" action="/rfq/${r.id}/award/${q.quote_id}"><button class="ghost">Award</button></form>`}</td></tr>`).join('')}</table>`
    : '<p class="mut">No quotes yet. Share the link or invite vendors below. Then ask Claude: <i>“Compare the quotes and recommend one.”</i></p>'}
${awaiting_reply.length ? `<p class="small mut">Awaiting reply: ${awaiting_reply.map((v) => esc(v.name || v.email)).join(', ')}</p>` : ''}</div>
${r.status === 'open' ? `<div class="card"><h2>Invite vendors by email</h2><form method="post" action="/rfq/${r.id}/invite">
<label>One per line: <span class="mut">Name, email@example.com</span></label><textarea name="vendors" rows="3" placeholder="Threadworks, sales@threadworks.com"></textarea>
<p><button>Send invites</button> <span class="small mut">Reminders go out automatically in the last 24 hours.</span></p></form></div>` : ''}`, user);
};

export const vendorPage = (r, v, error, done, f = {}) => page(r.title, `
<div class="card"><p class="mut small">Request for quote</p><h1>${esc(r.title)}</h1>
<p>${esc(r.description).replace(/\n/g, '<br>')}</p>
<p class="small mut">${r.quantity ? `<b>Quantity:</b> ${esc(r.quantity + ' ' + r.unit)} · ` : ''}${r.delivery_by ? `<b>Deliver by:</b> ${esc(r.delivery_by)} · ` : ''}${r.delivery_city ? `<b>Location:</b> ${esc(r.delivery_city)} · ` : ''}<b>Quotes due:</b> ${esc(r.deadline.replace('T', ' '))}</p></div>
${done ? `<div class="card"><div class="good">Thanks! Your quote was sent. You can reopen this link to update it until the deadline.</div></div>`
: r.status !== 'open' ? `<div class="card"><div class="err">This request is closed.</div></div>` : `
<div class="card"><h2>Your quote</h2>${msg(error)}<form method="post">
<div class="row">${field('Company name', 'vendor_name', f.vendor_name || v?.name || '', 'text', 'required')}${field('Email', 'vendor_email', f.vendor_email || v?.email || '', 'email', 'required')}</div>
<div class="row">${field(`Price per ${esc(r.unit.replace(/s$/, ''))} (${esc(r.currency)})`, 'unit_price', f.unit_price || '', 'number', 'step="any" min="0" required')}${field('Lead time (days)', 'lead_time_days', f.lead_time_days || '', 'number', 'min="0"')}</div>
${r.questions.map((q, i) => `<label>${esc(q)}</label><input name="answer_${i}" value="${esc(f['answer_' + i] || '')}">`).join('')}
<label>Notes (optional)</label><textarea name="notes">${esc(f.notes || '')}</textarea><p><button>Send quote</button></p></form></div>`}
<p class="foot">No account needed · Powered by QuoteRound</p>`);

export const connectPage = (user, url, good) => page('Connect Claude', `${msg(null, good)}<div class="card"><h1>Connect Claude</h1>
<p class="mut">Your personal connector link. Keep it private: anyone with it can act as you.</p><code>${esc(url)}</code>
<form method="post" action="/connect/rotate" style="margin-top:12px" onsubmit="return confirm('Rotate your connector key? Existing Claude connectors using the old link will stop working.')"><button class="ghost">Rotate key</button></form>
<h2 style="margin-top:20px">Steps (claude.ai or Claude app)</h2><ol>
<li>Open <b>Settings → Connectors → Add custom connector</b>.</li><li>Name: <b>QuoteRound</b>. Paste the link above into <b>URL</b>, leave OAuth fields empty, then <b>Add</b>.</li>
<li>In a new chat, enable the connector from the <b>+</b> / tools menu.</li>
<li>Ask: <i>“I need 200 branded hoodies for our offsite in Hyderabad, delivered by Jan 15, budget around ₹800 each. Quotes due in 5 days.”</i></li></ol>
<p class="small mut">Tools Claude gets: create_rfq, list_rfqs, get_rfq, update_rfq, invite_vendors, get_quotes, close_rfq. The app contains no AI and holds no AI keys. Your own Claude plan does the thinking.</p></div>`, user);

export const outboxPage = (user, rows) => page('Emails', `<h1>Email log</h1><p class="mut">Every email QuoteRound sends (invites, reminders, alerts).</p><div class="card scroll"><table><tr><th>To</th><th>Subject</th><th>Status</th><th>When</th></tr>
${rows.map((m) => `<tr><td class="small">${esc(m.to_email)}</td><td><details><summary>${esc(m.subject)}</summary><pre class="small" style="white-space:pre-wrap">${esc(m.body)}</pre></details></td><td class="small">${m.status}</td><td class="small mut">${esc(m.created_at)}</td></tr>`).join('') || '<tr><td colspan=4 class="mut">No emails yet.</td></tr>'}</table></div>`, user);
