// Quotations: priced offers that turn into an invoice when the client says yes.
import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { db, getSetting, setSetting } from './db.ts';
import { audit, type Auth } from './auth.ts';

type Row = Record<string, any>;
db.exec(`CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  number TEXT NOT NULL UNIQUE, issue_date TEXT NOT NULL, due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft', currency TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
  lines TEXT NOT NULL, invoice_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);`);

const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('en-CA');
const input = z.object({
  currency: z.enum(['INR', 'USD']), dueDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  status: z.enum(['Draft', 'Sent', 'Accepted', 'Declined']), notes: z.string().max(2000),
  lines: z.array(z.object({ description: z.string().trim().max(500), qty: z.number().min(0).max(1e6), rate: z.number().min(0).max(1e9) })).min(1).max(100),
});
const SELECT = 'SELECT q.*, it.name item_name, it.client, it.custom, inv.number invoice_number FROM quotes q JOIN items it ON it.id=q.item_id LEFT JOIN invoices inv ON inv.id=q.invoice_id';
const out = (r: Row) => {
  const custom = JSON.parse(r.custom);
  return { id: r.id, itemId: r.item_id, number: r.number, issueDate: r.issue_date, dueDate: r.due_date, status: r.status, currency: r.currency,
    notes: r.notes, lines: JSON.parse(r.lines), client: r.client, itemName: r.item_name, phone: custom.phone ?? '', email: custom.email ?? '',
    invoiceId: r.invoice_number ? r.invoice_id : '', invoiceNumber: r.invoice_number ?? '' };
};
const get = (id: string) => db.prepare(`${SELECT} WHERE q.id=?`).get(id) as Row | undefined;
const nextNumber = (key: string, prefix: string) => { const n = Number(getSetting(key) ?? 0) + 1; setSetting(key, String(n)); return `${prefix}-${String(n).padStart(4, '0')}`; };

// A lead follows its quotation along the pipeline. Only moves forward from the stages named, and only to a stage that exists.
function moveLead(itemId: string, from: string[], to: string) {
  const item = db.prepare("SELECT status FROM items WHERE id=? AND type_id='lead'").get(itemId) as Row | undefined;
  if (!item || !from.includes(item.status)) return;
  const stages = JSON.parse((db.prepare("SELECT stages FROM types WHERE id='lead'").get() as Row).stages) as string[];
  if (stages.includes(to)) db.prepare('UPDATE items SET status=?,updated_at=? WHERE id=?').run(to, now(), itemId);
}
const follow = (itemId: string, status: string) => {
  if (status === 'Sent') moveLead(itemId, ['New', 'Contacted'], 'Proposal');
  if (status === 'Accepted') moveLead(itemId, ['New', 'Contacted', 'Proposal'], 'Won');
};

export function quoteRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const bad = (c: any, m: string, code: any = 400) => c.json({ error: m }, code);
  const body = async <T extends z.ZodTypeAny>(c: any, s: T) => s.safeParse(await c.req.json().catch(() => null));

  api.get('/quotes', c => c.json((db.prepare(`${SELECT} ORDER BY q.number DESC`).all() as Row[]).map(out)));
  api.get('/quotes/:id', c => { const r = get(c.req.param('id')); return r ? c.json(out(r)) : bad(c, 'Quotation not found', 404); });
  api.post('/items/:id/quotes', async c => {
    const item = db.prepare('SELECT id,client FROM items WHERE id=?').get(c.req.param('id')) as Row | undefined;
    if (!item) return bad(c, 'Item not found', 404);
    if (!item.client) return bad(c, 'Add a client to this item first');
    const b = await body(c, input); if (!b.success) return bad(c, 'Check the lines and dates');
    const id = randomUUID(), q = b.data;
    db.prepare('INSERT INTO quotes(id,item_id,number,issue_date,due_date,status,currency,notes,lines,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(id, item.id, nextNumber('quote_counter', 'QTN'), today(), q.dueDate, q.status, q.currency, q.notes, JSON.stringify(q.lines), now());
    follow(item.id, q.status); audit(c.get('auth').actor, 'quote.create', item.id);
    return c.json(out(get(id)!), 201);
  });
  api.put('/quotes/:id', async c => {
    const r = get(c.req.param('id')); if (!r) return bad(c, 'Quotation not found', 404);
    const b = await body(c, input); if (!b.success) return bad(c, 'Check the lines and dates');
    const q = b.data;
    db.prepare('UPDATE quotes SET currency=?,due_date=?,status=?,notes=?,lines=? WHERE id=?').run(q.currency, q.dueDate, q.status, q.notes, JSON.stringify(q.lines), r.id);
    follow(r.item_id, q.status); audit(c.get('auth').actor, 'quote.update', r.number);
    return c.json(out(get(r.id)!));
  });
  api.delete('/quotes/:id', c => { db.prepare('DELETE FROM quotes WHERE id=?').run(c.req.param('id')); audit(c.get('auth').actor, 'quote.delete', c.req.param('id')); return c.json({ ok: true }); });
  // Accepts the quotation and writes the invoice. Asking twice gives back the same invoice.
  api.post('/quotes/:id/invoice', c => {
    const r = get(c.req.param('id')); if (!r) return bad(c, 'Quotation not found', 404);
    if (r.invoice_number) return c.json({ id: r.invoice_id, number: r.invoice_number });
    const id = randomUUID(), number = nextNumber('invoice_counter', 'INV');
    db.prepare("INSERT INTO invoices(id,item_id,number,issue_date,due_date,status,currency,notes,lines,created_at) VALUES(?,?,?,?,'','Draft',?,?,?,?)")
      .run(id, r.item_id, number, today(), r.currency, r.notes, r.lines, now());
    db.prepare("UPDATE quotes SET status='Accepted', invoice_id=? WHERE id=?").run(id, r.id);
    follow(r.item_id, 'Accepted'); audit(c.get('auth').actor, 'quote.invoice', r.number, number);
    return c.json({ id, number }, 201);
  });
}
