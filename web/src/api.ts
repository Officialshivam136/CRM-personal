export type Priority = 'Low' | 'Medium' | 'High';
export type FieldDef = { key: string; label: string; kind: 'text' | 'number' | 'date' | 'url' };
export type ItemType = { id: string; name: string; position: number; stages: string[]; fields: FieldDef[]; invoiceable: boolean };
export type Item = { id: string; typeId: string; name: string; link: string; status: string; client: string; priority: Priority;
  tags: string[]; notes: string; custom: Record<string, string>; nextFollowUp: string; createdAt: string; updatedAt: string };
export type Comm = { id: string; kind: 'Call' | 'Email' | 'WhatsApp' | 'Meeting'; date: string; text: string };
export type Currency = 'INR' | 'USD';
export type InvLine = { description: string; qty: number; rate: number };
export type Invoice = { id: string; itemId: string; number: string; issueDate: string; dueDate: string; status: 'Draft' | 'Sent' | 'Paid';
  currency: Currency; notes: string; lines: InvLine[]; client?: string; itemName?: string; paidAt?: string; phone?: string; email?: string };
export type Quote = { id: string; itemId: string; number: string; issueDate: string; dueDate: string; status: 'Draft' | 'Sent' | 'Accepted' | 'Declined';
  currency: Currency; notes: string; lines: InvLine[]; client: string; itemName: string; phone: string; email: string; invoiceId: string; invoiceNumber: string };
export type Service = { id: string; name: string; description: string; price: number; currency: Currency; unit: string; active: boolean };
export type Business = { name: string; address: string; email: string; phone: string; taxId: string; payment: string; upi: string };
export type ItemDetail = Item & { comms: Comm[]; invoices: Invoice[] };
export type Ev = { kind: 'follow-up' | 'invoice' | 'reminder'; link?: string; date: string; title: string; subtitle: string; itemId: string; overdue: boolean };
export type Dashboard = { today: string; needs: Ev[]; week: Ev[]; outstanding: Record<string, number>; totalItems: number;
  byType: { typeId: string; name: string; stages: { stage: string; count: number }[] }[]; attention: { id: string; name: string; type: string }[]; hosting: { provider: string; ref: string; name: string; detail: string }[]; approvals: DeployRequest[] };
export type DeployRequest = { id: string; provider: string; ref: string; name: string; requestedBy: string; status: string; createdAt: string; decidedAt: string | null; result: string };
export type Key = { id: string; name: string; prefix: string; scope: 'read' | 'write'; createdAt: string; lastUsedAt: string | null; revoked: boolean };

export class ApiError extends Error { constructor(msg: string, public status: number, public data: Record<string, any> = {}) { super(msg); } }

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch('/api' + path, { method, credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data.error ?? 'Request failed', r.status, data);
  return data as T;
}

export const money = (n: number, c: Currency | string) =>
  new Intl.NumberFormat(c === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: c, maximumFractionDigits: 2 }).format(n);
export const invoiceTotal = (lines: InvLine[]) => lines.reduce((s, l) => s + l.qty * l.rate, 0);
export const fmtDate = (d: string) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const todayStr = () => new Date().toLocaleDateString('en-CA');
