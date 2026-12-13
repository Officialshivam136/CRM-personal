# Shivam-CRM

A local-first CRM for one person who builds and sells websites and AI agents. It runs on your own computer,
keeps its data in a single SQLite file, and lets Claude work with your records without ever reaching your secrets.

[![CI](https://github.com/Officialshivam136/CRM-personal/actions/workflows/ci.yml/badge.svg)](https://github.com/Officialshivam136/CRM-personal/actions/workflows/ci.yml)

## Features

| Area | What you can do |
|---|---|
| **Leads** | Pipeline board (New, Contacted, Proposal, Won, Lost), expected value, follow-up dates |
| **Services** | Price list you can pick from while writing an invoice |
| **Invoices** | INR and USD, Draft / Sent / Paid, print or save as PDF with your business details |
| **Items and Types** | Website builds, deployed sites, agents and your own record types with custom fields |
| **Today** | Due follow-ups, things needing attention, pending approvals |
| **Hosting** | Vercel and Cloudflare sites with live status; redeploy Vercel sites with approval |
| **Social** | Read-only stats for YouTube, Facebook Pages and Instagram business accounts |
| **Mail** | Important Gmail and LinkedIn alert emails from several accounts |
| **Vault** | Card and bank details, encrypted with a separate vault password |
| **Ask Gemini** | Chat inside the CRM that reads and updates records |
| **MCP server** | Lets Claude Code use the CRM from any session |

## Quick start

Needs [Node.js](https://nodejs.org) 24 or newer.

```bash
git clone https://github.com/Officialshivam136/CRM-personal.git
cd CRM-personal
npm install
npm run build
npm start
```

Open <http://localhost:3100> and choose a password.

### Windows desktop shortcut

```powershell
powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1 -AutoStart
```

This puts **Shivam-CRM** on the desktop. It starts the server if needed and opens the CRM.
`-AutoStart` also starts it when you log in; leave it off if you only want the shortcut.

## Development

```bash
npm run dev        # UI on http://localhost:5173 with live reload, API on 3100
npm run typecheck
npm run build
```

**Stack:** TypeScript, [Hono](https://hono.dev), `node:sqlite`, Zod, React, Vite, Tailwind CSS, TanStack Query.

```
server/    API, auth, encryption, integrations, MCP server
web/       React app
scripts/   Windows launcher and shortcut, MCP helper
data/      Your database and key (created on first run, never committed)
```

## Security

- Password hashed with scrypt, optional two-factor login, login throttling, activity log.
- Integration tokens and AI API keys are encrypted with AES-256-GCM using `data/.secret`.
- The vault has its own password. It is never available to access keys or Claude.
- Mail is readable only from a signed-in browser. Messages are not stored on disk.
- The server listens on localhost only unless you set `HOST`.

**Back up the whole `data/` folder.** The database cannot be decrypted without `data/.secret`.

## Connecting services

### Ask Gemini

Open **Ask Gemini** and paste an API key from [Google AI Studio](https://aistudio.google.com/apikey). It can create and
update records and draft invoices. It cannot delete, and has no access to the vault, mail or deploys. What you ask and
the records it reads (names, phones, emails, notes) are sent to Google; on the free plan Google may use them to improve
its products. Model: `GEMINI_MODEL`.

### Claude Code (MCP)

1. In **Claude access**, create a key and copy it (it is shown once).
2. With the key on the clipboard, run from the project folder (PowerShell):

```powershell
claude mcp add shivam-crm -s user -e "CRM_API_KEY=$(Get-Clipboard)" -e CRM_URL=http://localhost:3100 -- node "$PWD\node_modules\tsx\dist\cli.mjs" "$PWD\server\mcp.ts"
```

The CRM must be running. Writing needs a **Read and update** key, and nothing can delete.
A redeploy requested by Claude runs only after you approve it in the CRM.

### Gmail and YouTube

Create a Google OAuth client, enable the **Gmail API** and **YouTube Data API**, and add the redirect address shown in the
CRM (`http://localhost:3100/api/social/callback`). Enter the client ID and secret under **Social**, then use
**Mail → Connect Gmail**. While the Google app is in "Testing", add each address as a test user; sign-ins expire after 7 days.

### Meta, Vercel and Cloudflare

**Social → Set up** walks through the Meta app. **Hosting** takes a Vercel token and a read-only Cloudflare token.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3100` | Server port |
| `HOST` | `127.0.0.1` | Listen address |
| `CRM_DB` | `data/shivam-crm.db` | Database file |
| `PUBLIC_URL` | not set | Public address when hosted on a server |
| `SETUP_TOKEN` | not set | Required to set the first password on a hosted server |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model for Claude message drafts |

## Hosting it on a server (optional)

The CRM is one long-running process with a database file, so it needs a server with a persistent disk. GitHub Pages,
Vercel and Workers will not run it. A `Dockerfile` and a `fly.toml` for [Fly.io](https://fly.io) are included.
Run a single instance, set `PUBLIC_URL` and `SETUP_TOKEN`, and turn on two-factor login.

### Lead import, lead finder and downloads

- **Import Google Sheet:** share the sheet as "Anyone with the link" and paste its link. The first row needs headings
  including Name or Business. Existing leads are skipped.
- **Find new leads:** pick a city and kind of business. Listings come from OpenStreetMap (© OpenStreetMap contributors),
  and contact details from each business's own website; unpublished details stay blank. It can run daily while the computer is on.
- **Gemini (optional):** an API key with billing enabled lets the finder use Gemini web search.
- **Google Sheet per search:** enable the **Google Sheets API** in your Google project, then **Connect Google Sheets**.
  The CRM asks only for access to the files it creates.
- **Download PDF / CSV:** all leads, or the leads from one search. PDF uses Microsoft Edge or Chrome on this computer.

### Messaging leads and backups

- **WhatsApp / Email buttons:** open a ready-written message in WhatsApp or Gmail. You read it and press send. The lead
  moves to Contacted with a follow-up in 3 days (untick the box to skip that).
- **Backups:** one copy a day in `data/backups` (last 14 kept), with an optional second folder in **Settings**.
  To restore: stop the CRM, replace `data/shivam-crm.db` with a backup copy, delete any `shivam-crm.db-wal` and
  `shivam-crm.db-shm` next to it, and start again. The second folder has no `data/.secret`: keep your own copy of that
  file somewhere safe, or connected accounts and two-factor login won't open after a restore.

### Quotations, payments, income and site watch

- **Quotations:** price services, print or save as PDF, then **Make invoice** when the client agrees.
- **UPI QR:** add your UPI ID in **Settings**; unpaid rupee invoices then print with a scan-to-pay code.
- **Remind:** on **Invoices**, open a ready-written payment reminder in WhatsApp or Gmail.
- **Today:** follow-ups that are due have WhatsApp and Email buttons.
- **Income:** paid amounts by month, what is waiting, and which services earn most.
- **Check website:** on a lead, a quick read of their home page with points you can put in your message.
- **Site watch (Hosting):** every 6 hours while the CRM runs, checks that sites in your items and hosting accounts are up and
  warns before an SSL certificate (14 days) or domain (30 days) runs out. Domain names are looked up through rdap.org.

### AI message drafts and phone access

- **Write with Gemini / Claude:** in the message box, pick a language and get a draft. Only the business name, city,
  service and website notes are sent to the AI. Uses your own key; check the text before sending.
- **Phone:** turn on two-factor login, then **Settings → Use on your phone**. Install Tailscale on both devices and run
  `tailscale serve --bg 3100`. Vault, mail, access keys and security settings stay on the computer. Never use
  `tailscale funnel`, which would make the CRM public.

### Automatic sheet leads and Google Calendar

- **Sheet:** Leads → Import Google Sheet → tick **Check this sheet every hour**. New rows become leads with a follow-up
  for today. A lead you delete stays deleted. The sheet must be shared as “Anyone with the link”, so anyone who has
  the link can read it.
- **Calendar:** enable the Google Calendar API in your Google project, then **Settings → Connect Google Calendar**.
  Follow-ups appear in a “Shivam-CRM” calendar at 10:00. The CRM can only use calendars it created.

### Job applications

**Job applications** tracks jobs from Saved to Offer or Rejected. Moving one to Applied fills in the date and sets a
follow-up in 7 days, which shows on Today and in Google Calendar. **Write** prepares a cover letter or follow-up from
your **About me** text and the pasted job description (a plain template, or Gemini/Claude with your own key). The CRM
doesn't send or apply anywhere. CSV download included.
