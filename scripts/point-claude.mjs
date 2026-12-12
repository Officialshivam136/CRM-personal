// Point Claude Code's shivam-crm connection at another address, keeping the same key.
// Usage: node scripts/point-claude.mjs https://shivam-crm.fly.dev
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const url = process.argv[2];
if (!/^https:\/\/|^http:\/\/localhost/.test(url ?? '')) { console.error('Give the CRM address, e.g. https://shivam-crm.fly.dev'); process.exit(1); }
const key = JSON.parse(readFileSync(homedir() + '/.claude.json', 'utf8')).mcpServers?.['shivam-crm']?.env?.CRM_API_KEY?.trim();
if (!key) { console.error('No existing shivam-crm connection found. Create a key under Claude access and use the command in the README.'); process.exit(1); }

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '');
const claude = (...a) => execFileSync('claude', a, { stdio: ['ignore', 'ignore', 'inherit'] });
claude('mcp', 'remove', 'shivam-crm', '-s', 'user');
claude('mcp', 'add', 'shivam-crm', '-s', 'user', '-e', `CRM_API_KEY=${key}`, '-e', `CRM_URL=${url}`, '--', 'node', `${root}/node_modules/tsx/dist/cli.mjs`, `${root}/server/mcp.ts`);
console.log(`Claude Code now uses ${url}. Open a new session to pick it up.`);
