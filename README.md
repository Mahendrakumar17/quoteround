# QuoteRound 🔁
**Claude writes the request. QuoteRound collects the quotes.**

Tell Claude what you need to buy. Claude turns it into a clean request for quote (RFQ) and sends it to QuoteRound over MCP.
QuoteRound hosts a public link that vendors answer **without an account and without Claude**, sends reminders, closes at the deadline,
and lets you edit everything by hand. Later you ask Claude, *"compare the quotes and recommend one"*, and it reads the results back over MCP.

**No AI inside.** No AI API keys, no model calls. The only AI-related dependency is the open MCP protocol SDK. The customer's own Claude plan does all the thinking.

## Try it (reviewers)
| | |
|---|---|
| Live app | https://quoteround.onrender.com |
| Test login | `demo@quoteround.app` / `demo1234` |
| MCP link | `https://quoteround.onrender.com/mcp/qr_ab96c6ed65fc125c955e0023110f484a69190c5c` : log in, open **Connect Claude**, copy your personal link |

### Connect to Claude (about 1 minute)
1. Claude → **Settings → Connectors → Add custom connector**
2. Name `QuoteRound`, paste your MCP link as the URL, leave OAuth fields empty, **Add**
3. New chat → enable the connector in the tools menu
4. Ask: *"I need 200 branded hoodies for our offsite in Hyderabad, delivered by Jan 15, budget around ₹800 each. Quotes due in 5 days."*
5. Open the app → the RFQ is there. Edit it, open the vendor link in a private window, submit a quote, then ask Claude *"Compare the quotes and recommend one."*

## MCP tools
`create_rfq` · `list_rfqs` · `get_rfq` · `update_rfq` · `invite_vendors` · `get_quotes` · `close_rfq` (with optional award)

## What the app does that Claude can't
- Stays online and hosts a **public page for third parties** (vendors never need Claude)
- **Waits**: auto-reminds vendors in the last 24h and auto-closes at the deadline (background job)
- Emails invites, new-quote alerts, award and rejection notices
- Gives a human an editor and a side-by-side comparison table

## Run locally
```bash
npm install
npm start            # http://localhost:3000, demo user is seeded
npm test             # end-to-end smoke test (start the server first: BASE=... KEY=...)
```

## Deploy (any host with a persistent disk, ~₹0–500/month)
**Render / Railway / Fly.io:** deploy this repo with the included `Dockerfile`, mount a volume at `/data`, set env vars from `.env.example`
(`BASE_URL` must be your public https URL). Email is optional: set `RESEND_API_KEY` + `MAIL_FROM` for real delivery;
otherwise every email is recorded in the in-app **Emails** page.

## Design notes
- Stack: Node 22, Express, SQLite (better-sqlite3), MCP Streamable HTTP (stateless) at `/mcp/:key`.
- Auth for MCP: a per-user secret key in the connector URL (works with Claude custom connectors with no OAuth setup), rotatable from **Connect Claude**. OAuth is the next step.
- The buyer's target price is private and never shown on the vendor page.
- Known limits of v1: single-currency per RFQ, no attachments, no vendor accounts.
