<div align="center">

# Shivam-CRM

**A local-first personal CRM for builders, freelancers, and job seekers.**  
Manage leads, job applications, invoices, hosting, social activity, mail, an encrypted password & finance vault, and **Ask Gemini** — all from one single SQLite file on your machine.

[![CI](https://github.com/Officialshivam136/CRM-personal/actions/workflows/ci.yml/badge.svg)](https://github.com/Officialshivam136/CRM-personal/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-24%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)

<br />

<img src="docs/screenshots/dashboard.png" alt="Shivam-CRM Dashboard" width="100%" />

</div>

---

## 🎬 Launch Video (30s)

Watch the 30-second animated product launch trailer showcasing the dashboard, leads pipeline, job applications + Gmail collector, encrypted password vault, invoices, social alerts, and **Ask Gemini**.

<p align="center">
  <a href="docs/shivam-crm-launch.mp4">
    <img src="https://img.shields.io/badge/▶%20Watch%20Launch%20Video-1080p%20MP4%20(30s)-f59e0b?style=for-the-badge" alt="Watch Launch Video" />
  </a>
</p>

<div align="center">
  <video src="https://raw.githubusercontent.com/Officialshivam136/CRM-personal/main/docs/shivam-crm-launch.mp4" controls width="100%"></video>
</div>

---

## ✨ Features

| Area | What you can do |
|---|---|
| **Today Dashboard** | Overdue and due-today follow-ups, next 7 days, lead pipeline summary, unpaid invoices, site health alerts, and social activity updates |
| **Leads** | Drag-and-drop pipeline (`New`, `Contacted`, `Proposal`, `Won`, `Lost`), OpenStreetMap & Gemini lead finder, Google Sheet import & hourly sync, WhatsApp/Email message drafts, PDF/CSV export |
| **Job Applications** | Track roles from `Saved` → `Applied` → `Interview` → `Offer` / `Rejected`, auto-filled follow-ups, cover letter & follow-up writer (Template / Gemini / Claude), CSV export, and **linked Gmail application emails** |
| **Mail** | Read-only multi-account Gmail view with tabs for **Important**, **Applications** (tagged `Offer`, `Interview`, `Rejected`, `Applied`), **LinkedIn**, and **Instagram** alerts — never saved to disk |
| **Vault (Password Manager)** | Encrypted **Logins** (with username/password quick-copy, URL launcher, live search, strength meter, and CSPRNG password generator), **Cards**, **Bank accounts**, **Subscriptions**, and **Secure notes** — protected by a separate master password & recovery key |
| **Services, Quotes & Invoices** | Service catalog, printable quotations that convert to INR/USD invoices, UPI QR codes on unpaid rupee invoices, payment reminders, and monthly **Income** reports |
| **Hosting & Site Watch** | Vercel and Cloudflare site status, approval-gated Vercel redeploys, plus automated uptime, SSL expiry (14d), and RDAP domain expiry (30d) checks |
| **Social** | Read-only OAuth connections for **YouTube** (Google), **Facebook Pages & Instagram** (Meta), and **LinkedIn**, hourly syncs, 7-day follower trends, and an **Activity notifications** feed |
| **Ask Gemini** | Built-in AI assistant with CRM tool access (reads/updates records, drafts invoices) and automatic fallback across Gemini Flash models (`gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-3.8-flash`) |
| **Custom Types & Items** | Create your own record types with custom stages and fields for websites, agents, deployments, or anything else |

---

## 📸 Screenshots

### Leads Pipeline
Drag-and-drop leads across stages, launch ready-written WhatsApp/Email drafts, import from Google Sheets, or find new local businesses.

<img src="docs/screenshots/leads.png" alt="Leads Pipeline" width="100%" />

### Job Applications & Email Tracking
Track every role, write tailored cover letters, and match application, interview, offer, and recruiter emails directly from Gmail.

<img src="docs/screenshots/jobs.png" alt="Job Applications Pipeline" width="100%" />

### Encrypted Vault & Password Manager
Store logins, cards, bank accounts, subscriptions, and secure notes with AES-256-GCM encryption, quick-copy buttons, auto-clearing clipboard (30s), and a built-in password generator.

<img src="docs/screenshots/vault.png" alt="Vault Password Manager" width="100%" />

### Social Connections & Activity Notifications
Monitor YouTube, Facebook, Instagram, and LinkedIn connections in one place, with automatic follower/post/engagement change alerts.

<img src="docs/screenshots/social.png" alt="Social Connections and Activity" width="100%" />

### Invoices
Create INR and USD invoices with print/PDF support, UPI QR codes, payment status tracking, and one-click reminders.

<img src="docs/screenshots/invoices.png" alt="Invoices Screen" width="100%" />

---

## 🚀 Quick Start

Requires **[Node.js](https://nodejs.org) 24 or newer**.

```bash
git clone https://github.com/Officialshivam136/CRM-personal.git
cd CRM-personal
npm install
npm run build
npm start
```

Open **<http://localhost:3100>** and create your login password.

### Windows Desktop Shortcut (optional)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1 -AutoStart
```

Creates a **Shivam-CRM** desktop shortcut that launches the server when needed and opens the app. Omit `-AutoStart` if you don't want it starting on login.

---

## 🛠️ Development

```bash
npm run dev        # Vite UI on http://localhost:5173 + Hono API on :3100
npm run typecheck  # Strict TypeScript check (server + web)
npm run build      # Production frontend bundle -> dist/
npm start          # Run production server on http://localhost:3100
```

### Tech Stack
- **Backend:** TypeScript, [Hono](https://hono.dev), `node:sqlite` (WAL mode), Zod
- **Frontend:** React 19, Vite, Tailwind CSS v4, TanStack Query, React Router, Lucide Icons
- **Security:** `scrypt`, AES-256-GCM, TOTP 2FA, CSRF origin checks, strict CSP

### Project Structure

```text
server/
  index.ts         # Hono app, core CRUD routes, dashboard, static SPA serving
  db.ts            # SQLite schema, WAL setup, built-in types
  auth.ts          # Sessions, scrypt hashing, rate limiting, audit log
  secret.ts        # AES-256-GCM token/key encryption using data/.secret
  twofactor.ts     # TOTP 2FA + one-time recovery codes
  vault.ts         # Separate-password encrypted vault & password manager
  mail.ts          # Read-only in-memory Gmail reader (Important, Applications, LinkedIn, Instagram)
  jobs.ts          # Job pipeline rules, cover letter drafts, Gmail matching, CSV export
  leads.ts         # Sheet import, OpenStreetMap/Gemini finder, Gemini API client with fallback
  assistant.ts     # Ask Gemini in-app chat with CRM tool calling
  draft.ts         # AI message drafts (Gemini / Claude)
  social.ts        # YouTube, Meta/Instagram & LinkedIn OAuth + activity tracking
  hosting.ts       # Vercel/Cloudflare sync & approval-gated redeploys
  watch.ts         # Uptime, SSL, and RDAP domain expiry checks
  quotes.ts        # Quotations -> invoice conversion
  business.ts      # Services, business details, invoices, income report
  calendar.ts      # Google Calendar follow-up sync
  backup.ts        # Daily SQLite VACUUM INTO backups
  phone.ts         # Tailscale remote access gate
web/src/           # React SPA (pages, shell, components, API client)
docs/screenshots/  # README UI screenshots (generated from isolated demo data)
scripts/           # Windows launcher & desktop shortcut helpers
data/              # Local SQLite DB & encryption key (gitignored)
```

---

## 🔒 Security Model

- **Login & 2FA:** Passwords hashed with `scrypt`, 14-day `HttpOnly` + `SameSite=Strict` cookies, login throttling, strict CSP/security headers, and optional TOTP two-factor login with recovery codes.
- **Encryption at rest:** Third-party tokens and AI API keys are encrypted with **AES-256-GCM** using `data/.secret`.
- **Isolated Vault:** Uses a random Data Encryption Key (DEK) wrapped by your separate vault password (`scrypt`) and a one-time recovery key. Auto-locks after 5 idle minutes; copied secrets auto-clear after 30 seconds.
- **Read-only Mail:** Emails are read into memory with a 5-minute TTL and **never written to disk**.
- **Local-only by default:** Listens on `127.0.0.1` unless `HOST` is overridden. Phone access via Tailscale blocks Vault, Mail, Backups, and Security settings.

> **Important:** Back up the entire `data/` folder (`shivam-crm.db` **and** `.secret`). Encrypted tokens and 2FA cannot be decrypted without `data/.secret`.

---

## 🔌 Connecting Integrations

### Ask Gemini
Open **Ask Gemini** and paste an API key from [Google AI Studio](https://aistudio.google.com/apikey). Uses `gemini-3.5-flash-lite` by default with automatic fallback to `gemini-3.1-flash-lite` and `gemini-3.8-flash` if a model times out or hits high demand. Override with `GEMINI_MODEL`.

### Gmail, YouTube, Google Sheets & Calendar
1. Create a Google Cloud OAuth client (`Web application`).
2. Add `http://localhost:3100/api/social/callback` as an authorized redirect URI.
3. Enable the APIs you want (**Gmail API**, **YouTube Data API v3**, **Google Sheets API**, **Google Calendar API**).
4. Enter the Client ID and Secret under **Social → Google**, then connect each service.

### Meta (Facebook & Instagram) & LinkedIn
- **Meta:** Add your Business App ID & Secret under **Social → Meta** to sync Facebook Pages and Instagram business/creator accounts with live follower and post activity alerts.
- **LinkedIn:** Add your LinkedIn Developer Client ID & Secret under **Social → LinkedIn** (OpenID Connect). LinkedIn activity notifications also arrive automatically via **Mail → LinkedIn** when Gmail is connected.
- **Personal Instagram:** Email alerts are collected under **Mail → Instagram** even without a Meta Business app.

### Vercel & Cloudflare
Add a Vercel token and a read-only Cloudflare token on the **Hosting** screen to monitor deployments and trigger approval-gated Vercel redeploys.

---

## ⚙️ Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3100` | Server port |
| `HOST` | `127.0.0.1` | Listen address (`0.0.0.0` in Docker) |
| `CRM_DB` | `data/shivam-crm.db` | Path to SQLite database |
| `PUBLIC_URL` | *(unset)* | Public base URL when hosted online |
| `SETUP_TOKEN` | *(unset)* | Required to claim first-run setup when `PUBLIC_URL` is set |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Primary Gemini model (with automatic fallback) |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Optional Claude model for message drafts |

---

## ☁️ Hosting

Because Shivam-CRM uses a single SQLite file and background schedulers, deploy it as **one always-on instance with a persistent disk** (static/serverless hosts like Vercel, Netlify, GitHub Pages, or Cloudflare Workers cannot run it):

- **Fly.io (included):** A ready-to-use [Dockerfile](Dockerfile), [fly.toml](fly.toml) (`sin` region, 512MB RAM, `/data` volume), and [start.sh](start.sh) are included. Set `PUBLIC_URL` and `SETUP_TOKEN`, keep `min_machines_running = 1` (single machine only), and enable 2FA immediately.
- **VPS / Railway / Render:** Run the Docker image with a persistent volume mounted at `/data` and `CRM_DB=/data/shivam-crm.db`.
- **Private phone access (free):** Keep it running on your PC, enable 2FA, turn on **Settings → Use on your phone**, and run `tailscale serve --bg 3100` *(never `tailscale funnel`)*.

### Backups & Restore
One consistent `VACUUM INTO` snapshot is saved daily in `data/backups/` (last 14 kept), plus an optional second folder in **Settings** (without `.secret`).

To restore:
1. Stop the CRM.
2. Replace `data/shivam-crm.db` with your backup copy.
3. Delete any `shivam-crm.db-wal` and `shivam-crm.db-shm` files next to it.
4. Keep your original `data/.secret` in place and start the CRM again.
