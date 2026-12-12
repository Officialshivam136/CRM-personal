// Reads a business's own website for the contact details it publishes. Addresses come from outside data, so every
// hop is checked: only public http(s) hosts, small pages, short timeouts.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const UA = 'crm-lead-finder/1.0';
const LOCAL_OK = !!process.env.LEADGEN_ALLOW_LOCAL; // tests only
const privateIp = (ip: string): boolean => {
  if (ip.includes(':')) {
    const v = ip.toLowerCase();
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
};
export async function allowed(u: URL) {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (LOCAL_OK) return true;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map(a => a.address);
  return ips.length > 0 && !ips.some(privateIp);
}

async function page(url: string): Promise<{ html: string; url: URL } | null> {
  try {
    let u = new URL(url);
    for (let hop = 0; hop < 4; hop++) {
      if (!(await allowed(u))) return null;
      const r = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(9000) });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location')!, u); continue; }
      if (!r.ok || !/html/.test(r.headers.get('content-type') ?? '') || !r.body) return null;
      const chunks: Uint8Array[] = []; let size = 0;
      for await (const c of r.body as any as AsyncIterable<Uint8Array>) { chunks.push(c); size += c.length; if (size > 1_000_000) break; }
      return { html: Buffer.concat(chunks).toString('utf8'), url: u };
    }
  } catch { /* unreachable site: no details */ }
  return null;
}

// One page as a visitor gets it: the status, how long it took and the first megabyte of HTML.
export async function probe(url: string): Promise<{ status: number; ms: number; html: string; url: URL }> {
  let u = new URL(url);
  const start = Date.now();
  for (let hop = 0; hop < 5; hop++) {
    if (!(await allowed(u))) throw new Error('not a public web address');
    const r = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(12_000) })
      .catch(e => { throw new Error((e as any).cause?.code ?? (e as Error).name); });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location')!, u); continue; }
    const chunks: Uint8Array[] = []; let size = 0;
    if (r.body) for await (const c of r.body as any as AsyncIterable<Uint8Array>) { chunks.push(c); size += c.length; if (size > 1_000_000) break; }
    return { status: r.status, ms: Date.now() - start, html: Buffer.concat(chunks).toString('utf8'), url: u };
  }
  throw new Error('too many redirects');
}

const decode = (s: string) => s.replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]{1,5});/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const badEmail = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(example|domain|email|yourdomain|sentry|wixpress|godaddy)\b|^(noreply|no-reply|donotreply)@|@2x/i;
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export type Contacts = { reachable: boolean; email: string; phone: string; linkedin: string; instagram: string; facebook: string };

function extract(html: string, out: Contacts) {
  const text = decode(html);
  const hrefs = [...text.matchAll(/href\s*=\s*["']([^"']{1,500})["']/gi)].map(m => m[1].trim());
  const mail = [...hrefs.filter(h => /^mailto:/i.test(h)).map(h => safeDecode(h.slice(7).split('?')[0])),
    ...(text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').match(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,10}/g) ?? [])]
    .map(e => e.trim().toLowerCase()).find(e => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) && !badEmail.test(e));
  out.email ||= mail ?? '';
  const tel = hrefs.find(h => /^tel:/i.test(h) && h.replace(/\D/g, '').length >= 8);
  out.phone ||= tel ? safeDecode(tel.slice(4)).trim().slice(0, 30) : '';
  // The ?query is tracking noise, except on facebook.com/profile.php?id=… where it names the page.
  const social = (re: RegExp) => { const h = hrefs.find(x => re.test(x)) ?? ''; return h.includes('profile.php?id=') ? h : h.split('?')[0]; };
  out.linkedin ||= social(/^https?:\/\/([a-z]+\.)?linkedin\.com\/(company|in|school)\/[^/?#]+/i);
  out.instagram ||= social(/^https?:\/\/(www\.)?instagram\.com\/(?!p\/|reel|explore|accounts|share)[A-Za-z0-9._]{2,}/i);
  out.facebook ||= social(/^https?:\/\/(www\.|m\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr\b|profile\.php(?!\?id=))[^/?#]{2,}/i);
}

export async function readContacts(website: string): Promise<Contacts> {
  const out: Contacts = { reachable: false, email: '', phone: '', linkedin: '', instagram: '', facebook: '' };
  const home = await page(website);
  if (!home) return out;
  out.reachable = true; extract(home.html, out);
  const contact = [...home.html.matchAll(/href\s*=\s*["']([^"'#]{1,300})["']/gi)].map(m => m[1])
    .filter(h => /contact|about/i.test(h) && !/^(mailto|tel|javascript):/i.test(h)).sort((a, b) => Number(/contact/i.test(b)) - Number(/contact/i.test(a)));
  for (const h of [...new Set(contact)].slice(0, 2)) {
    if (out.email && out.phone) break;
    let next: URL; try { next = new URL(h, home.url); } catch { continue; }
    if (next.host !== home.url.host) continue;
    const p = await page(next.href); if (p) extract(p.html, out);
  }
  return out;
}
