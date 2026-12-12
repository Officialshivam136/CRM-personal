import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const file = resolve(process.env.CRM_DB ?? 'data/shivam-crm.db');
mkdirSync(dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS types (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, position INTEGER NOT NULL DEFAULT 0,
  stages TEXT NOT NULL, fields TEXT NOT NULL DEFAULT '[]', invoiceable INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, type_id TEXT NOT NULL REFERENCES types(id),
  name TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
  client TEXT NOT NULL DEFAULT '', priority TEXT NOT NULL DEFAULT 'Medium',
  tags TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', custom TEXT NOT NULL DEFAULT '{}',
  next_follow_up TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS items_type ON items(type_id);
CREATE TABLE IF NOT EXISTS comms (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, date TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  number TEXT NOT NULL UNIQUE, issue_date TEXT NOT NULL, due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft', currency TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
  lines TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  scope TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT, revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL,
  action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT ''
);
`);

export const getSetting = (k: string): string | undefined =>
  (db.prepare('SELECT value FROM settings WHERE key=?').get(k) as { value: string } | undefined)?.value;
export const setSetting = (k: string, v: string) =>
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);

// Seed the starting types once. Stages are editable later from the Types screen.
if (!(db.prepare('SELECT COUNT(*) c FROM types').get() as { c: number }).c) {
  const ins = db.prepare('INSERT INTO types(id,name,position,stages,fields,invoiceable) VALUES(?,?,?,?,?,1)');
  ins.run('website-build', 'Website build', 0, JSON.stringify(['Lead', 'In progress', 'Review', 'Delivered']), '[]');
  ins.run('deployed-site', 'Deployed site', 1, JSON.stringify(['Live', 'Attention', 'Archived']), '[]');
  ins.run('agent', 'Agent', 2, JSON.stringify(['Idea', 'Building', 'Running', 'Deprecated']), '[]');
}
if (!getSetting('currency')) setSetting('currency', 'INR');

db.exec(`
CREATE TABLE IF NOT EXISTS integrations (
  provider TEXT PRIMARY KEY, token_enc TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
  connected_at TEXT NOT NULL, last_sync_at TEXT, last_error TEXT NOT NULL DEFAULT '', warnings TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS hosted_sites (
  provider TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, account TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '', domains TEXT NOT NULL DEFAULT '[]', repo TEXT NOT NULL DEFAULT '', branch TEXT NOT NULL DEFAULT '',
  health TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', last_deploy_at TEXT, last_deploy_msg TEXT NOT NULL DEFAULT '',
  synced_at TEXT NOT NULL, PRIMARY KEY (provider, ref)
);
`);
export const dataDir = dirname(file);

// The day an invoice was marked paid, for the income report.
if (!db.prepare('PRAGMA table_info(invoices)').all().some((c: any) => c.name === 'paid_at')) db.exec("ALTER TABLE invoices ADD COLUMN paid_at TEXT NOT NULL DEFAULT ''");

// Social accounts are ordinary items of a built-in type, so they get boards, reminders and Claude access for free.
db.prepare('INSERT OR IGNORE INTO types(id,name,position,stages,fields,invoiceable) VALUES(?,?,?,?,?,0)').run(
  'social-account', 'Social account', 90, JSON.stringify(['Active', 'Attention', 'Dormant']),
  JSON.stringify([{ key: 'platform', label: 'Platform', kind: 'text' }, { key: 'handle', label: 'Handle', kind: 'text' }, { key: 'followers', label: 'Followers', kind: 'number' }]));

db.exec(`
CREATE TABLE IF NOT EXISTS vault_entries (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, enc TEXT NOT NULL,
  remind_on TEXT NOT NULL DEFAULT '', remind_label TEXT NOT NULL DEFAULT '', remind_repeat TEXT NOT NULL DEFAULT 'none',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
`);

// Leads are ordinary items of a built-in type, so they get pipeline boards, follow-ups, a call log and invoices.
db.prepare('INSERT OR IGNORE INTO types(id,name,position,stages,fields,invoiceable) VALUES(?,?,?,?,?,1)').run(
  'lead', 'Lead', 3, JSON.stringify(['New', 'Contacted', 'Proposal', 'Won', 'Lost']),
  JSON.stringify([{ key: 'phone', label: 'Phone', kind: 'text' }, { key: 'email', label: 'Email', kind: 'text' }, { key: 'source', label: 'Source', kind: 'text' },
    { key: 'service', label: 'Service wanted', kind: 'text' }, { key: 'value', label: 'Expected value', kind: 'number' }]));

db.exec(`CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR', unit TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);`);
