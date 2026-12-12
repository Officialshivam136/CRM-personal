// A copy of the database every day, kept inside data/backups and optionally in a second folder (another drive, or a
// synced folder). The key in data/.secret is copied only to data/backups, never to the second folder, so that folder
// alone can't open stored account tokens. Signed-in browser only.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Hono } from 'hono';
import { z } from 'zod';
import { dataDir, db, getSetting, setSetting } from './db.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';

const KEEP = 14;
const NAME = /^shivam-crm-\d{4}-\d{2}-\d{2}\.db$/; // only files with this name are ever removed
const local = join(dataDir, 'backups');
const fileName = () => `shivam-crm-${new Date().toLocaleDateString('en-CA')}.db`;
const list = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter(f => NAME.test(f)).sort().reverse() : []);
const prune = (dir: string) => list(dir).slice(KEEP).forEach(f => rmSync(join(dir, f), { force: true }));
let lastError = '';

export function backupNow() {
  mkdirSync(local, { recursive: true });
  const file = join(local, fileName()), tmp = file + '.tmp';
  rmSync(tmp, { force: true });
  db.prepare('VACUUM INTO ?').run(tmp); // a consistent copy even while the CRM is in use
  renameSync(tmp, file);
  const secret = join(dataDir, '.secret');
  if (existsSync(secret)) copyFileSync(secret, join(local, '.secret'));
  prune(local);

  lastError = '';
  const second = getSetting('backup_folder');
  if (second) {
    try {
      if (!existsSync(second)) throw new Error('the folder isn’t there (is the drive plugged in?)');
      copyFileSync(file, join(second, fileName())); prune(second);
    } catch (e) { lastError = `Couldn’t copy to the second folder: ${(e as Error).message}`; }
  }
  setSetting('backup_at', new Date().toISOString());
}

const status = () => ({ folder: local, second: getSetting('backup_folder') ?? '', last: getSetting('backup_at') ?? '', count: list(local).length, error: lastError });

export function startBackupScheduler() {
  const tick = () => {
    if (existsSync(join(local, fileName()))) return;
    try { backupNow(); } catch (e) { lastError = `Backup failed: ${(e as Error).message}`; console.error('[backup]', lastError); }
  };
  setTimeout(tick, 5_000).unref(); setInterval(tick, 60 * 60_000).unref();
}

export function backupRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  api.get('/backups', sessionOnly, c => c.json(status()));
  api.post('/backups', sessionOnly, c => {
    try { backupNow(); } catch (e) { return c.json({ error: `Backup failed: ${(e as Error).message}` }, 500); }
    audit('you', 'backup.run');
    return c.json(status());
  });
  api.put('/backups/folder', sessionOnly, async c => {
    const b = z.object({ folder: z.string().trim().max(400) }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: 'Enter a folder path' }, 400);
    const folder = b.data.folder.replace(/^"|"$/g, '');
    if (folder && !(isAbsolute(folder) && existsSync(folder) && statSync(folder).isDirectory()))
      return c.json({ error: 'That folder doesn’t exist. Make it first, then paste its full path.' }, 400);
    setSetting('backup_folder', folder); audit('you', 'backup.folder');
    if (folder) backupNow();
    return c.json(status());
  });
}
