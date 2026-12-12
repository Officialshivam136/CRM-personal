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
| **Ask Claude** | Chat inside the CRM that reads and updates records |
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
- Integration tokens and the Claude API key are encrypted with AES-256-GCM using `data/.secret`.
- The vault has its own password. It is never available to access keys or Claude.
- Mail is readable only from a signed-in browser. Messages are not stored on disk.
- The server listens on localhost only unless you set `HOST`.

**Back up the whole `data/` folder.** The database cannot be decrypted without `data/.secret`.

## Connecting services

### Claude inside the CRM

Open **Ask Claude** and paste an API key from the [Claude Console](https://platform.claude.com/settings/keys), or sign in
once with `ant auth login`. API use is billed separately from a Claude subscription, and the records Claude reads are sent
to Anthropic. It can create and update records and draft invoices. It cannot delete, and has no access to the vault, mail
or deploys.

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
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model used by Ask Claude |

## Hosting it on a server (optional)

The CRM is one long-running process with a database file, so it needs a server with a persistent disk. GitHub Pages,
Vercel and Workers will not run it. A `Dockerfile` and a `fly.toml` for [Fly.io](https://fly.io) are included.
Run a single instance, set `PUBLIC_URL` and `SETUP_TOKEN`, and turn on two-factor login.
