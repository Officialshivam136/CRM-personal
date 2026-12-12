// Service catalogue, the all-invoices list, and the sender details printed on invoices.
import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { db, getSetting, setSetting } from './db.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';

type Row = Record<string, any>;
const serviceInput = z.object({
  name: z.string().trim().min(1).max(120), description: z.string().max(1000), price: z.number().min(0).max(1e9),
  currency: z.enum(['INR', 'USD']), unit: z.string().trim().max(40), active: z.boolean(),
});
const business = z.object({
  name: z.string().max(160), address: z.string().max(600), email: z.string().max(160), phone: z.string().max(60),
  taxId: z.string().max(60), payment: z.string().max(800),
  upi: z.string().trim().regex(/^$|^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]+$/).default(''),
});
const emptyBusiness = { name: '', address: '', email: '', phone: '', taxId: '', payment: '', upi: '' };
const toService = (r: Row) => ({ id: r.id, name: r.name, description: r.description, price: r.price, currency: r.currency, unit: r.unit, active: !!r.active });

export function businessRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const bad = (c: any, m: string, code = 400) => c.json({ error: m }, code);
  const body = async <T extends z.ZodTypeAny>(c: any, s: T) => s.safeParse(await c.req.json().catch(() => null));

  api.get('/services', c => c.json((db.prepare('SELECT * FROM services ORDER BY active DESC, name COLLATE NOCASE').all() as Row[]).map(toService)));
  api.post('/services', async c => {
    const b = await body(c, serviceInput); if (!b.success) return bad(c, 'Give the service a name and a price of 0 or more');
    const id = randomUUID(), s = b.data;
    db.prepare('INSERT INTO services(id,name,description,price,currency,unit,active) VALUES(?,?,?,?,?,?,?)').run(id, s.name, s.description, s.price, s.currency, s.unit, s.active ? 1 : 0);
    audit(c.get('auth').actor, 'service.create', id, s.name); return c.json({ id }, 201);
  });
  api.put('/services/:id', async c => {
    const b = await body(c, serviceInput); if (!b.success) return bad(c, 'Give the service a name and a price of 0 or more');
    const s = b.data;
    const r = db.prepare('UPDATE services SET name=?,description=?,price=?,currency=?,unit=?,active=? WHERE id=?').run(s.name, s.description, s.price, s.currency, s.unit, s.active ? 1 : 0, c.req.param('id'));
    if (!r.changes) return bad(c, 'Service not found', 404);
    audit(c.get('auth').actor, 'service.update', c.req.param('id'), s.name); return c.json({ ok: true });
  });
  api.delete('/services/:id', c => { db.prepare('DELETE FROM services WHERE id=?').run(c.req.param('id')); audit(c.get('auth').actor, 'service.delete', c.req.param('id')); return c.json({ ok: true }); });

  api.get('/invoices', c => c.json((db.prepare('SELECT i.*, it.name item_name, it.client, it.custom FROM invoices i JOIN items it ON it.id=i.item_id ORDER BY i.number DESC').all() as Row[])
    .map(r => ({ id: r.id, itemId: r.item_id, number: r.number, issueDate: r.issue_date, dueDate: r.due_date, status: r.status, currency: r.currency,
      notes: r.notes, lines: JSON.parse(r.lines), client: r.client, itemName: r.item_name, paidAt: r.paid_at,
      phone: JSON.parse(r.custom).phone ?? '', email: JSON.parse(r.custom).email ?? '' }))));

  api.get('/business', c => c.json({ ...emptyBusiness, ...JSON.parse(getSetting('business') ?? '{}') }));
  api.put('/business', sessionOnly, async c => {
    const b = await body(c, business); if (!b.success) return bad(c, b.error.issues[0]?.path[0] === 'upi' ? 'A UPI ID looks like name@bank' : 'One of the fields is too long');
    setSetting('business', JSON.stringify(b.data)); audit('you', 'business.update'); return c.json({ ok: true });
  });
}
