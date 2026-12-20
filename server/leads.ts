// Leads in and out: import from a Google Sheet link, a daily finder for new businesses, a Google Sheet of each
// day's finds, and PDF / CSV downloads. Signed-in browser only.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Hono } from 'hono';
import { z } from 'zod';
import { db, getSetting, setSetting } from './db.ts';
import { decrypt, encrypt } from './secret.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';
import { appFor, form, googleAuthUrl, http, redirectUriFor, URLS, type Tokens } from './social.ts';
import { readContacts } from './webpage.ts';

type Row = Record<string, any>;
const API = {
  csv: process.env.SHEETS_CSV ?? 'https://docs.google.com/spreadsheets/d',
  sheets: process.env.SHEETS_API ?? 'https://sheets.googleapis.com/v4/spreadsheets',
  nominatim: process.env.NOMINATIM_API ?? 'https://nominatim.openstreetmap.org/search',
  // Free public servers that are often busy, so there are spares.
  overpass: process.env.OVERPASS_API ? [process.env.OVERPASS_API] : ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  gemini: process.env.GEMINI_API ?? 'https://generativelanguage.googleapis.com/v1beta/models',
};
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
const GEMINI_MODELS = [...new Set([GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'])];
const SHEET_SCOPE = 'https://www.googleapis.com/auth/drive.file'; // only files this app creates
const UA = { 'User-Agent': 'crm-lead-finder/1.0' };
const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('en-CA');

db.exec(`CREATE TABLE IF NOT EXISTS lead_runs (
  id TEXT PRIMARY KEY, day TEXT NOT NULL, started_at TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
  query TEXT NOT NULL DEFAULT '', added INTEGER NOT NULL DEFAULT 0, lead_ids TEXT NOT NULL DEFAULT '[]',
  sheet_url TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
);`);

// The Lead type gets the contact fields the finder and importer fill in.
const EXTRA_FIELDS = [['website', 'Website', 'url'], ['linkedin', 'LinkedIn', 'url'], ['instagram', 'Instagram', 'url'], ['facebook', 'Facebook', 'url'], ['city', 'City', 'text']];
{
  const t = db.prepare("SELECT fields FROM types WHERE id='lead'").get() as Row | undefined;
  if (t) {
    const fields = JSON.parse(t.fields) as { key: string; label: string; kind: string }[];
    const add = EXTRA_FIELDS.filter(([k]) => !fields.some(f => f.key === k)).map(([key, label, kind]) => ({ key, label, kind }));
    if (add.length) db.prepare("UPDATE types SET fields=? WHERE id='lead'").run(JSON.stringify([...fields, ...add]));
  }
}

// ---------- leads ----------
type Lead = { name: string; custom: Record<string, string>; notes?: string };
const digits = (s = '') => s.replace(/\D/g, '').slice(-10);
const host = (s = '') => { try { return new URL(s).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
// Directory and social sites host many businesses, so there the whole address identifies one, not the domain.
const SHARED = /(^|\.)(facebook|instagram|linkedin|google|business\.site|wixsite|wordpress|blogspot|justdial|zomato|swiggy|tripadvisor|indiamart|linktr)\b/;
const siteKey = (s = '') => { const h = host(s); if (!h) return ''; return SHARED.test(h) || h === 'localhost' ? `w:${s.toLowerCase().replace(/^https?:\/\/(www\.)?|\/$/g, '')}` : `w:${h}`; };
const keysOf = (l: Lead) => [
  `n:${l.name.trim().toLowerCase()}|${(l.custom.city ?? '').toLowerCase()}`,
  digits(l.custom.phone).length >= 8 ? `p:${digits(l.custom.phone)}` : '', l.custom.email ? `e:${l.custom.email.toLowerCase()}` : '',
  siteKey(l.custom.website),
].filter(Boolean);
const leadRows = () => (db.prepare("SELECT * FROM items WHERE type_id='lead' ORDER BY created_at DESC").all() as Row[])
  .map(r => ({ id: r.id as string, name: r.name as string, status: r.status as string, custom: JSON.parse(r.custom) as Record<string, string>, createdAt: r.created_at as string }));
const knownKeys = () => new Set(leadRows().flatMap(keysOf));

function insertLead(l: Lead, tags: string[]) {
  const t = db.prepare("SELECT stages FROM types WHERE id='lead'").get() as Row | undefined;
  if (!t) throw new Error('The Lead type was deleted. Add it again on the Types screen.');
  const id = randomUUID(), ts = now(), name = l.name.trim().slice(0, 200);
  const custom = Object.fromEntries(Object.entries(l.custom).filter(([, v]) => v).map(([k, v]) => [k.slice(0, 60), v.slice(0, 2000)]));
  db.prepare("INSERT INTO items(id,type_id,name,status,client,tags,notes,custom,created_at,updated_at) VALUES(?,'lead',?,?,?,?,?,?,?,?)")
    .run(id, name, JSON.parse(t.stages)[0], name, JSON.stringify(tags), l.notes ?? '', JSON.stringify(custom), ts, ts);
  return id;
}

// ---------- import from a Google Sheet ----------
function parseCsv(text: string) {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
// Order matters: specific headings are claimed before the catch-all "name".
const HEADINGS: [string, RegExp][] = [
  ['email', /e-?mail/i], ['phone', /phone|mobile|contact ?(no|number)|whats ?app/i], ['linkedin', /linked ?in/i], ['instagram', /insta/i], ['facebook', /facebook|^fb/i],
  ['website', /web ?site|^url$|domain/i], ['city', /city|location|area|address/i], ['service', /service|requirement|interest/i], ['value', /value|budget|amount|price/i],
  ['source', /source/i], ['notes', /note|remark|comment|description/i], ['name', /business|company|name|lead|client|shop/i],
];
async function readSheet(url: string): Promise<Lead[]> {
  const m = url.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (!m) throw new Error('Paste the link of a Google Sheet (it starts with https://docs.google.com/spreadsheets/d/).');
  const gid = url.match(/[#&?]gid=(\d+)/)?.[1];
  const r = await fetch(`${API.csv}/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok || !/csv/.test(r.headers.get('content-type') ?? '')) throw new Error('Couldn’t read that sheet. In Google Sheets choose Share → General access → “Anyone with the link” (Viewer), then try again.');
  const text = await r.text();
  if (text.length > 3_000_000) throw new Error('That sheet is too large. Split it into smaller tabs.');
  const [head, ...rows] = parseCsv(text.replace(/^﻿/, ''));
  if (!head) throw new Error('The sheet is empty.');
  const col: Record<string, number> = {};
  for (const [key, re] of HEADINGS) { const i = head.findIndex((h, n) => re.test(h.trim()) && !Object.values(col).includes(n)); if (i >= 0) col[key] = i; }
  if (col.name === undefined) throw new Error('No name column found. The first row needs a heading such as “Name” or “Business”.');
  const used = new Set(Object.values(col));
  return rows.slice(0, 2000).map(r => {
    const get = (k: string) => (col[k] === undefined ? '' : (r[col[k]] ?? '').trim());
    const custom: Record<string, string> = {};
    for (const k of Object.keys(col)) if (k !== 'name' && k !== 'notes') custom[k] = get(k);
    head.forEach((h, i) => { if (!used.has(i) && h.trim() && r[i]?.trim()) custom[h.trim()] = r[i].trim(); });
    return { name: get('name'), custom, notes: get('notes') };
  }).filter(l => l.name);
}

// ---------- checking a sheet every hour ----------
// Every row ever imported is remembered, so a lead that was deleted here doesn't come back from the sheet.
db.exec('CREATE TABLE IF NOT EXISTS sheet_seen (key TEXT PRIMARY KEY)');
const remember = (leads: Lead[]) => { const add = db.prepare('INSERT OR IGNORE INTO sheet_seen(key) VALUES(?)'); leads.flatMap(keysOf).forEach(k => add.run(k)); };
const autoSheet = () => ({ on: false, url: '', at: '', added: 0, error: '', ...JSON.parse(getSetting('sheet_auto') ?? '{}') as { on?: boolean; url?: string; at?: string; added?: number; error?: string } });
function importRows(rows: Lead[], skipSeen: boolean, followUp: string) {
  const known = knownKeys(), seen = new Set(skipSeen ? (db.prepare('SELECT key FROM sheet_seen').all() as Row[]).map(r => r.key as string) : []);
  const fresh = rows.filter(l => { const k = keysOf(l); if (k.some(x => known.has(x) || seen.has(x))) return false; k.forEach(x => known.add(x)); return true; });
  db.exec('BEGIN');
  try {
    for (const l of fresh) {
      l.custom.source ||= 'Google Sheet';
      const id = insertLead(l, ['sheet']);
      if (followUp) db.prepare('UPDATE items SET next_follow_up=? WHERE id=?').run(followUp, id);
    }
    remember(rows); db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return fresh.length;
}
let checking = false;
async function checkSheet(actor: string) {
  const a = autoSheet(); if (!a.url || checking) return a;
  checking = true;
  try {
    const rows = await readSheet(a.url);
    // New arrivals are put on Today's list so they aren't missed.
    const added = importRows(rows, true, today());
    if (added) audit(actor, 'leads.sheet-auto', '', `${added} added`);
    setSetting('sheet_auto', JSON.stringify({ ...autoSheet(), at: now(), added, error: '' }));
  } catch (e) { setSetting('sheet_auto', JSON.stringify({ ...autoSheet(), at: now(), added: 0, error: (e as Error).message.slice(0, 300) })); }
  finally { checking = false; }
  return autoSheet();
}

// ---------- finding new businesses ----------
export const CATEGORIES: Record<string, { label: string; tags: string[] }> = {
  restaurant: { label: 'Restaurants and cafés', tags: ['amenity=restaurant', 'amenity=cafe'] },
  hotel: { label: 'Hotels and guest houses', tags: ['tourism=hotel', 'tourism=guest_house'] },
  clinic: { label: 'Clinics, doctors and dentists', tags: ['amenity=clinic', 'amenity=doctors', 'amenity=dentist', 'amenity=hospital'] },
  gym: { label: 'Gyms and fitness', tags: ['leisure=fitness_centre'] },
  salon: { label: 'Salons and spas', tags: ['shop=hairdresser', 'shop=beauty'] },
  education: { label: 'Schools and coaching', tags: ['amenity=school', 'amenity=college', 'amenity=prep_school', 'amenity=language_school'] },
  realestate: { label: 'Real estate agents', tags: ['office=estate_agent'] },
  retail: { label: 'Shops (clothing, furniture, jewellery, electronics)', tags: ['shop=clothes', 'shop=furniture', 'shop=jewelry', 'shop=electronics'] },
  travel: { label: 'Travel agencies', tags: ['shop=travel_agency'] },
  company: { label: 'Companies and IT offices', tags: ['office=company', 'office=it'] },
};
const config = z.object({
  city: z.string().trim().max(80), category: z.enum(Object.keys(CATEGORIES) as [string, ...string[]]),
  count: z.number().int().min(1).max(50), website: z.enum(['any', 'without', 'with']), daily: z.boolean(), hour: z.number().int().min(0).max(23),
});
type Config = z.infer<typeof config>;
const DEFAULTS: Config = { city: '', category: 'restaurant', count: 10, website: 'any', daily: false, hour: 10 };
const getConfig = (): Config => ({ ...DEFAULTS, ...JSON.parse(getSetting('leadgen') ?? '{}') });
type Found = { name: string; website: string; phone: string; email: string; linkedin: string; instagram: string; facebook: string; city: string };

const web = (s = '') => {
  const v = s.split(';')[0].trim(); if (!v) return '';
  try { const u = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v); return u.hostname.includes('.') || process.env.LEADGEN_ALLOW_LOCAL ? u.href : ''; } catch { return ''; }
};
const profile = (s: string | undefined, base: string) => !s ? '' : /^https?:/i.test(s) ? s : base + s.replace(/^@/, '');

async function askMap(query: string): Promise<Row> {
  let why = '', empty: Row | null = null;
  for (const url of API.overpass) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }).toString(), signal: AbortSignal.timeout(75_000) });
      if (!r.ok) { why = `HTTP ${r.status}`; continue; }
      const data = (await r.json()) as Row;
      if (data.elements?.length) return data;
      // An overloaded server can answer “OK” with nothing in it, so ask the next one before believing that.
      if (data.remark) why = 'timed out'; else empty = data;
    } catch (e) { why = e instanceof SyntaxError ? 'unreadable reply' : (e as Error).message; }
  }
  if (empty) return empty;
  throw new Error(`The free map servers are busy (${why}). Try again in a few minutes.`);
}
async function fromMap(c: Config): Promise<Found[]> {
  const geo = await fetch(`${API.nominatim}?${new URLSearchParams({ q: c.city, format: 'json', limit: '1' })}`, { headers: UA, signal: AbortSignal.timeout(20_000) });
  if (!geo.ok) throw new Error(`The map search is busy (HTTP ${geo.status}). Try again in a minute.`);
  const at = ((await geo.json()) as Row[])[0];
  if (!at) throw new Error(`Couldn’t find a place called “${c.city}”.`);
  const parts = CATEGORIES[c.category].tags.map(t => { const [k, v] = t.split('='); return `nwr["${k}"="${v}"]["name"];`; });
  // A box about 15 km each way. Map servers answer this far faster than a radius search, which times out in big cities.
  const lat = +at.lat, lon = +at.lon, dLat = 0.135, dLon = dLat / Math.cos(lat * Math.PI / 180);
  const box = [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map(n => n.toFixed(4)).join(',');
  const query = `[out:json][timeout:60][bbox:${box}];(${parts.join('')});out tags 3000;`;
  const data = await askMap(query);
  const found: Found[] = (data.elements ?? []).map((e: Row) => {
    const t = e.tags ?? {};
    return { name: String(t['name:en'] ?? t.name), website: web(t.website ?? t['contact:website'] ?? t.url), phone: String(t.phone ?? t['contact:phone'] ?? t['contact:mobile'] ?? t.mobile ?? '').split(';')[0].trim(),
      email: String(t.email ?? t['contact:email'] ?? '').split(';')[0].trim(), linkedin: profile(t['contact:linkedin'], 'https://www.linkedin.com/company/'),
      instagram: profile(t['contact:instagram'], 'https://www.instagram.com/'), facebook: profile(t['contact:facebook'], 'https://www.facebook.com/'), city: String(t['addr:city'] ?? c.city) };
  });
  // Keep only businesses someone can actually contact, in random order so each day brings different ones.
  return found.filter(f => f.phone || f.email || f.website || f.instagram || f.facebook).map(f => [Math.random(), f] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

// Gemini searches the web for names and websites only. Contact details are then read from each website,
// so a number or address the model made up can't end up in a lead.
async function fromGemini(c: Config, key: string, skip: string[]): Promise<Found[]> {
  const prompt = `Use Google Search to find ${c.count * 2} real, currently operating businesses in ${c.city} in this category: ${CATEGORIES[c.category].label}. `
    + `Prefer small independent businesses over large chains. Do not include any of these: ${skip.slice(0, 80).join('; ') || 'none'}. `
    + 'Reply with only a JSON array of objects with keys "name" and "website" (the business’s own website, or "" if it has none).';
  const r = await http(`${API.gemini}/${GEMINI_MODEL}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }) });
  const text: string = (r.candidates?.[0]?.content?.parts ?? []).map((p: Row) => p.text ?? '').join('');
  let list: Row[]; try { list = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); } catch { throw new Error('Gemini’s answer wasn’t a list of businesses.'); }
  return list.filter(x => typeof x?.name === 'string' && x.name.trim()).map(x => ({ name: x.name.trim(), website: web(String(x.website ?? '')), phone: '', email: '', linkedin: '', instagram: '', facebook: '', city: c.city }));
}

export const GEMINI_API = API.gemini;
export { GEMINI_MODEL, GEMINI_MODELS };
export const geminiKey = () => { const v = getSetting('gemini_key'); return v ? decrypt(v) : ''; };

export async function geminiGenerate(body: unknown, timeoutMs = 20_000): Promise<{ model: string; data: any }> {
  const key = geminiKey();
  if (!key) throw new Error('Connect Gemini first.');
  let lastErr = '';
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(`${API.gemini}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return { model, data: await res.json() };
      const why = String(((await res.json().catch(() => null)) as any)?.error?.message ?? res.status).slice(0, 200);
      lastErr = res.status === 429 ? 'Gemini’s usage limit is reached. Wait a minute and try again.' : `Gemini (${model}) returned an error: ${why}`;
      if ([400, 401, 403].includes(res.status)) throw new Error(lastErr);
      console.warn(`[gemini] ${model} failed (${res.status}), trying fallback`);
    } catch (e) {
      if (e instanceof Error && e.message === lastErr) throw e;
      const err = e as Error;
      lastErr = err.name === 'TimeoutError'
        ? `Gemini (${model}) timed out.`
        : `Couldn’t reach Gemini (${model}): ${err.message}`;
      console.warn(`[gemini] ${model} error:`, err.name, err.message);
    }
  }
  throw new Error(lastErr || 'Couldn’t reach Gemini.');
}

async function collect(c: Config) {
  const known = knownKeys(), notes: string[] = [];
  let source = 'OpenStreetMap', list: Found[] | null = null;
  const key = geminiKey();
  if (key) {
    try { list = await fromGemini(c, key, leadRows().map(l => l.name)); source = 'Gemini'; }
    catch (e) { notes.push(`Gemini couldn’t search (${(e as Error).message.slice(0, 160)}), so the free map data was used.`); }
  }
  list ??= await fromMap(c);
  for (const f of list) {
    const k = /(^|\.)facebook\.com$/.test(host(f.website)) ? 'facebook' : /(^|\.)instagram\.com$/.test(host(f.website)) ? 'instagram' : null;
    if (k) { f[k] ||= f.website; f.website = ''; }
  }
  const out: Lead[] = [];
  const queue = list.filter(f => (c.website === 'without' ? !f.website : c.website === 'with' ? !!f.website : true));
  for (let i = 0; i < queue.length && out.length < c.count; i += 6) {
    const batch = await Promise.all(queue.slice(i, i + 6).map(async f => {
      const lead: Lead = { name: f.name, custom: { city: f.city, website: f.website, phone: f.phone, email: f.email, linkedin: f.linkedin, instagram: f.instagram, facebook: f.facebook } };
      if (keysOf(lead).some(k => known.has(k))) return null;
      if (f.website) {
        const got = await readContacts(f.website);
        if (!got.reachable && source === 'Gemini') return null; // a website that doesn't open may be invented
        for (const k of ['email', 'phone', 'linkedin', 'instagram', 'facebook'] as const) lead.custom[k] ||= got[k];
      }
      return ['phone', 'email', 'website', 'instagram', 'facebook', 'linkedin'].some(k => lead.custom[k]) || source === 'Gemini' ? lead : null;
    }));
    for (const l of batch) {
      if (!l || out.length >= c.count || keysOf(l).some(k => known.has(k))) continue;
      keysOf(l).forEach(k => known.add(k));
      l.custom.source = `Lead finder (${source})`; l.custom.service = l.custom.website ? '' : 'Website';
      out.push(l);
    }
  }
  return { leads: out, source, notes };
}

// ---------- Google Sheets (writing) ----------
const sheetTokens = () => { const v = getSetting('sheets_token'); return v ? JSON.parse(decrypt(v)) as Tokens : null; };
const saveSheetTokens = (t: Tokens) => setSetting('sheets_token', encrypt(JSON.stringify(t)));
async function sheetAccess(): Promise<string> {
  const t = sheetTokens()!;
  if (t.expiresAt && t.expiresAt > Date.now() + 60_000) return t.access;
  const app = appFor('google'); if (!app || !t.refresh) throw new Error('Reconnect Google Sheets.');
  const r = await http(URLS.googleToken, form({ client_id: app.clientId, client_secret: app.secret, refresh_token: t.refresh, grant_type: 'refresh_token' }))
    .catch(e => { throw (e as any).code === 'invalid_grant' ? new Error('Google Sheets access expired. Reconnect.') : e; });
  saveSheetTokens({ access: r.access_token, refresh: r.refresh_token ?? t.refresh, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 });
  return r.access_token;
}
const COLUMNS = [['Business', 'name'], ['Phone', 'phone'], ['Email', 'email'], ['Website', 'website'], ['LinkedIn', 'linkedin'], ['Instagram', 'instagram'], ['Facebook', 'facebook'], ['City', 'city'], ['Source', 'source']] as const;
const table = (leads: { name: string; custom: Record<string, string> }[]) => [COLUMNS.map(c => c[0] as string), ...leads.map(l => COLUMNS.map(([, k]) => (k === 'name' ? l.name : l.custom[k] ?? '')))];

async function makeSheet(title: string, leads: Lead[]): Promise<string> {
  const token = await sheetAccess(), json = { 'Content-Type': 'application/json' };
  const made = await http(API.sheets, { method: 'POST', token, headers: json, body: JSON.stringify({ properties: { title }, sheets: [{ properties: { title: 'Leads', gridProperties: { frozenRowCount: 1 } } }] }) });
  // RAW: a business name beginning with "=" stays text instead of becoming a formula.
  await http(`${API.sheets}/${made.spreadsheetId}/values/Leads!A1?valueInputOption=RAW`, { method: 'PUT', token, headers: json, body: JSON.stringify({ values: table(leads) }) });
  return made.spreadsheetUrl;
}

// ---------- a run ----------
let running = false;
async function run(actor: string) {
  if (running) throw new Error('A search is already running.');
  const c = getConfig();
  if (!c.city) throw new Error('Enter a city first.');
  running = true;
  const id = randomUUID(), day = today();
  db.prepare("INSERT INTO lead_runs(id,day,started_at,status,query) VALUES(?,?,?,'running',?)").run(id, day, now(), `${CATEGORIES[c.category].label} in ${c.city}`);
  try {
    const { leads, source, notes } = await collect(c);
    const ids = leads.map(l => insertLead(l, ['auto']));
    let sheet = '';
    if (leads.length && sheetTokens()) { try { sheet = await makeSheet(`Leads ${day} - ${c.city}`, leads); } catch (e) { notes.push(`Google Sheet not created: ${(e as Error).message.slice(0, 200)}`); } }
    if (!leads.length) notes.push('No new businesses found for this search. Try another category or city.');
    else if (leads.length < c.count) notes.push(`Only ${leads.length} new ones were available.`);
    db.prepare("UPDATE lead_runs SET status='done',source=?,added=?,lead_ids=?,sheet_url=?,note=? WHERE id=?").run(source, ids.length, JSON.stringify(ids), sheet, notes.join(' '), id);
    audit(actor, 'leads.find', id, `${ids.length} from ${source}`);
    return id;
  } catch (e) {
    db.prepare("UPDATE lead_runs SET status='failed',note=? WHERE id=?").run((e as Error).message.slice(0, 400), id);
    throw e;
  } finally { running = false; }
}

// Runs once a day after the chosen hour; if the computer was off then, it runs when the CRM next starts.
export function startLeadScheduler() {
  db.prepare("UPDATE lead_runs SET status='failed', note='The CRM stopped during this search.' WHERE status='running'").run();
  const sheet = () => { if (autoSheet().on) void checkSheet('sheet import'); };
  setTimeout(sheet, 20_000).unref(); setInterval(sheet, 60 * 60_000).unref();
  const tick = () => {
    const c = getConfig();
    if (!c.daily || !c.city || running || new Date().getHours() < c.hour) return;
    const tries = db.prepare('SELECT status FROM lead_runs WHERE day=?').all(today()) as Row[];
    if (tries.some(r => r.status === 'done') || tries.length >= 3) return;
    run('lead finder').catch(e => console.error('[leads]', (e as Error).message));
  };
  setTimeout(tick, 30_000).unref(); setInterval(tick, 15 * 60_000).unref();
}

// ---------- downloads ----------
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const link = (u: string, label: string) => (/^https?:\/\//i.test(u) ? `<a href="${esc(u)}">${label}</a>` : '');
function printHtml(title: string, leads: ReturnType<typeof leadRows>) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A4 landscape;margin:11mm}body{font:10.5px/1.45 "Segoe UI",system-ui,sans-serif;color:#15201e;margin:0}h1{font:400 24px Georgia,serif;margin:0 0 2px}p{margin:0 0 10px;color:#5b6b68}
table{width:100%;border-collapse:collapse;table-layout:fixed}th{text-align:left;border-bottom:1.5px solid #15201e;padding:4px 6px}td{border-bottom:1px solid #dce2e0;padding:5px 6px;vertical-align:top;overflow-wrap:anywhere}tr{break-inside:avoid}a{color:#0f4c45;margin-right:6px}
</style></head><body><h1>${esc(title)}</h1><p>${leads.length} lead${leads.length === 1 ? '' : 's'}, ${esc(new Date().toLocaleDateString('en-GB', { dateStyle: 'medium' }))}</p>
<table><colgroup><col style="width:3%"><col style="width:19%"><col style="width:13%"><col style="width:20%"><col style="width:21%"><col style="width:14%"><col style="width:10%"></colgroup>
<thead><tr><th>#</th><th>Business</th><th>Phone</th><th>Email</th><th>Website</th><th>Social</th><th>Stage</th></tr></thead><tbody>${leads.map((l, i) => {
    const x = l.custom;
    return `<tr><td>${i + 1}</td><td><b>${esc(l.name)}</b><br>${esc(x.city ?? '')}</td><td>${esc(x.phone ?? '')}</td><td>${esc(x.email ?? '')}</td><td>${link(x.website ?? '', esc((x.website ?? '').replace(/^https?:\/\/(www\.)?|\/$/g, '')))}</td><td>${link(x.linkedin ?? '', 'LinkedIn')}${link(x.instagram ?? '', 'Instagram')}${link(x.facebook ?? '', 'Facebook')}</td><td>${esc(l.status)}</td></tr>`;
  }).join('')}</tbody></table></body></html>`;
}
const BROWSERS = [process.env.PDF_BROWSER, ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [join(process.env[v]!, 'Microsoft/Edge/Application/msedge.exe'), join(process.env[v]!, 'Google/Chrome/Application/chrome.exe')] : []),
  '/usr/bin/chromium', '/usr/bin/google-chrome'];
async function toPdf(html: string): Promise<Buffer | null> {
  const exe = BROWSERS.find(p => p && existsSync(p)); if (!exe) return null;
  const dir = await mkdtemp(join(tmpdir(), 'crm-pdf-'));
  try {
    const src = join(dir, 'leads.html'), out = join(dir, 'leads.pdf');
    await writeFile(src, html);
    await promisify(execFile)(exe, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(dir, 'profile')}`, '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(src).href], { timeout: 60_000 });
    let size = -1;
    for (let i = 0; i < 100; i++) {
      const s = await stat(out).then(x => x.size, () => -1);
      if (s > 0 && s === size) return await readFile(out);
      size = s;
      await new Promise(r => setTimeout(r, 300));
    }
    return null;
  } catch (e) { console.error('[pdf]', (e as Error).message); return null; }
  finally { await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }).catch(() => {}); }
}
function selection(runId?: string) {
  const all = leadRows();
  if (!runId) return { title: 'Leads', leads: all };
  const r = db.prepare('SELECT * FROM lead_runs WHERE id=?').get(runId) as Row | undefined;
  const ids = new Set(r ? JSON.parse(r.lead_ids) as string[] : []);
  return { title: r ? `Leads ${r.day}: ${r.query}` : 'Leads', leads: all.filter(l => ids.has(l.id)) };
}
// A leading =, @ or a non-phone +/- would run as a formula when the CSV is opened in a spreadsheet.
export const csvCell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) && !/^\+[\d\s()-]+$/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;

// ---------- outreach ----------
// Wording for first messages. {name} and {city} are filled in per lead. The CRM never sends; the user does.
const OUTREACH = {
  noSite: 'Hi {name} team,\n\nI build websites for businesses in {city}, and I couldn’t find a website for you. Would you like to see a free sample design?\n\nThank you',
  site: 'Hi {name} team,\n\nI build websites and AI assistants for businesses in {city}. I came across your website and have a couple of ideas to help you get more enquiries. May I share them?\n\nThank you',
  subject: 'An idea for {name}',
  followUp: 'Hi {name} team,\n\nJust following up on my last message. Would you like me to share those ideas? A short call works too.\n\nThank you',
};
const outreach = z.object({ noSite: z.string().trim().min(1).max(1500), site: z.string().trim().min(1).max(1500), subject: z.string().trim().min(1).max(200), followUp: z.string().trim().min(1).max(1500).default(OUTREACH.followUp) });

// Records the message, moves a new lead to Contacted and sets a follow-up unless a later one is already there.
function contacted(id: string, kind: string, text: string) {
  const r = db.prepare("SELECT status,next_follow_up FROM items WHERE id=? AND type_id='lead'").get(id) as Row | undefined;
  if (!r) return false;
  const stages = JSON.parse((db.prepare("SELECT stages FROM types WHERE id='lead'").get() as Row).stages) as string[];
  const status = r.status === stages[0] && stages.includes('Contacted') ? 'Contacted' : r.status;
  const due = new Date(Date.now() + 3 * 864e5).toLocaleDateString('en-CA');
  db.prepare('INSERT INTO comms(id,item_id,kind,date,text,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(), id, kind, today(), text, now());
  db.prepare('UPDATE items SET status=?,next_follow_up=?,updated_at=? WHERE id=?').run(status, r.next_follow_up > today() ? r.next_follow_up : due, now(), id);
  return true;
}

export function leadRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const bad = (c: any, m: string, code: any = 400) => c.json({ error: m }, code);
  const body = async <T extends z.ZodTypeAny>(c: any, s: T) => s.safeParse(await c.req.json().catch(() => null));
  api.use('/leads/*', sessionOnly);

  api.get('/leads/finder', c => c.json({
    config: getConfig(), categories: Object.entries(CATEGORIES).map(([id, v]) => ({ id, label: v.label })), running,
    gemini: !!geminiKey(), sheets: { connected: !!sheetTokens(), googleReady: !!appFor('google'), redirectUri: redirectUriFor(c) },
    lastLink: getSetting('leads_sheet_link') ?? '', auto: autoSheet(),
    runs: (db.prepare('SELECT * FROM lead_runs ORDER BY started_at DESC LIMIT 15').all() as Row[])
      .map(r => ({ id: r.id, day: r.day, status: r.status, source: r.source, query: r.query, added: r.added, sheetUrl: r.sheet_url, note: r.note })),
  }));
  api.put('/leads/finder', async c => {
    const b = await body(c, config); if (!b.success) return bad(c, 'Check the city and number of leads (1 to 50).');
    setSetting('leadgen', JSON.stringify(b.data)); audit('you', 'leads.settings'); return c.json({ ok: true });
  });
  api.post('/leads/finder/run', async c => {
    try { return c.json({ runId: await run('you') }); } catch (e) { return bad(c, (e as Error).message, 502); }
  });
  api.put('/leads/gemini-key', async c => {
    const b = await body(c, z.object({ apiKey: z.string().trim().min(20).max(300) })); if (!b.success) return bad(c, 'That doesn’t look like an API key');
    setSetting('gemini_key', encrypt(b.data.apiKey)); audit('you', 'leads.gemini-key'); return c.json({ ok: true });
  });
  api.delete('/leads/gemini-key', c => { db.prepare("DELETE FROM settings WHERE key='gemini_key'").run(); audit('you', 'leads.gemini-key-removed'); return c.json({ ok: true }); });

  api.post('/leads/sheets/connect', c => {
    const url = googleAuthUrl(c, [SHEET_SCOPE], '/leads', async t => { saveSheetTokens(t); audit('you', 'leads.sheets-connect'); });
    return url ? c.json({ url }) : bad(c, 'Add your Google app’s client ID and secret under Social first.');
  });
  api.delete('/leads/sheets', c => { db.prepare("DELETE FROM settings WHERE key='sheets_token'").run(); audit('you', 'leads.sheets-disconnect'); return c.json({ ok: true }); });

  api.get('/leads/outreach', c => c.json({ ...OUTREACH, ...JSON.parse(getSetting('outreach') ?? '{}') }));
  api.put('/leads/outreach', async c => {
    const b = await body(c, outreach); if (!b.success) return bad(c, 'Write a message first');
    setSetting('outreach', JSON.stringify(b.data)); audit('you', 'leads.outreach-wording'); return c.json({ ok: true });
  });
  api.post('/leads/:id/contacted', async c => {
    const b = await body(c, z.object({ kind: z.enum(['WhatsApp', 'Email']), text: z.string().trim().min(1).max(5000) })); if (!b.success) return bad(c, 'Write a message first');
    if (!contacted(c.req.param('id'), b.data.kind, b.data.text)) return bad(c, 'Lead not found', 404);
    audit('you', 'leads.contacted', c.req.param('id'), b.data.kind); return c.json({ ok: true });
  });

  api.post('/leads/import', async c => {
    const b = await body(c, z.object({ url: z.string().trim().max(600), save: z.boolean() })); if (!b.success) return bad(c, 'Paste a Google Sheet link');
    try {
      const rows = await readSheet(b.data.url), known = knownKeys();
      const fresh = rows.filter(l => { const k = keysOf(l); if (k.some(x => known.has(x))) return false; k.forEach(x => known.add(x)); return true; });
      if (b.data.save) {
        // Importing by hand brings back deleted rows too.
        importRows(rows, false, '');
        setSetting('leads_sheet_link', b.data.url); audit('you', 'leads.import', '', `${fresh.length} added`);
      }
      return c.json({ total: rows.length, fresh: fresh.length, preview: fresh.slice(0, 8).map(l => ({ name: l.name, phone: l.custom.phone ?? '', email: l.custom.email ?? '' })) });
    } catch (e) { return bad(c, (e as Error).message); }
  });

  api.put('/leads/sheet-auto', async c => {
    const b = await body(c, z.object({ on: z.boolean(), url: z.string().trim().max(600).default('') })); if (!b.success) return bad(c, 'Paste a Google Sheet link');
    if (!b.data.on) { setSetting('sheet_auto', JSON.stringify({ ...autoSheet(), on: false })); audit('you', 'leads.sheet-auto-off'); return c.json(autoSheet()); }
    if (!b.data.url) return bad(c, 'Paste a Google Sheet link');
    try { await readSheet(b.data.url); } catch (e) { return bad(c, (e as Error).message); }
    setSetting('sheet_auto', JSON.stringify({ on: true, url: b.data.url }));
    setSetting('leads_sheet_link', b.data.url); audit('you', 'leads.sheet-auto-on');
    return c.json(await checkSheet('you'));
  });

  api.get('/leads/export/pdf', async c => {
    const { title, leads } = selection(c.req.query('run'));
    const html = printHtml(title, leads), pdf = await toPdf(html);
    // Without Edge or Chrome on the machine, show the page so it can be printed to PDF by hand.
    if (!pdf) return c.html(html);
    return c.body(new Uint8Array(pdf), 200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="leads-${today()}.pdf"` });
  });
  api.get('/leads/export/csv', c => {
    const { leads } = selection(c.req.query('run'));
    return c.body('﻿' + table(leads).map(r => r.map(csvCell).join(',')).join('\r\n'), 200,
      { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="leads-${today()}.csv"` });
  });
}
