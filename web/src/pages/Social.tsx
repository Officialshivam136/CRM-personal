import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Plus } from 'lucide-react';
import { api, type Item, type ItemType } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, StageDot, errMsg } from '../ui';
import { FollowUp } from './Items';
import SocialLive from './SocialLive';

const PLATFORMS: Record<string, (h: string) => string> = {
  Instagram: h => `https://instagram.com/${h}`, Facebook: h => `https://facebook.com/${h}`, YouTube: h => `https://youtube.com/@${h}`,
  LinkedIn: h => `https://linkedin.com/company/${h}`, 'X (Twitter)': h => `https://x.com/${h}`, TikTok: h => `https://tiktok.com/@${h}`,
  Threads: h => `https://threads.net/@${h}`, 'Google Business': () => '', Other: () => '',
};
const clean = (h: string) => h.trim().replace(/^@/, '');

export default function Social() {
  const qc = useQueryClient(), nav = useNavigate();
  const types = useQuery({ queryKey: ['types'], queryFn: () => api<ItemType[]>('/types') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const [adding, setAdding] = useState(false);
  const type = types.data?.find(t => t.id === 'social-account');
  const accounts = useMemo(() => (items.data ?? []).filter(i => i.typeId === 'social-account')
    .sort((a, b) => (a.custom.platform ?? '').localeCompare(b.custom.platform ?? '') || a.name.localeCompare(b.name)), [items.data]);
  const byPlatform = useMemo(() => { const m = new Map<string, Item[]>(); accounts.forEach(a => { const p = a.custom.platform || 'Other'; m.set(p, [...(m.get(p) ?? []), a]); }); return [...m]; }, [accounts]);
  const needs = accounts.filter(a => a.status === 'Attention').length;

  return (
    <div>
      <PageTitle title="Social" sub={accounts.length ? `${accounts.length} account${accounts.length === 1 ? '' : 's'} in your list${needs ? ` · ${needs} need${needs === 1 ? 's' : ''} attention` : ''}` : 'Keep every handle in one place, with a reminder date for logins and renewals.'}
        action={type ? <Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} />Add account</Button> : undefined} />
      <SocialLive />
      <h2 className="mb-3 text-[15px] font-semibold">Your list</h2>
      {!type ? <Empty>The Social account type was deleted. Create a type named “Social account” on the Types screen to use this page.</Empty>
        : !accounts.length ? <Empty>No accounts yet. Add your business handles to see them together.</Empty> : (
        <div className="space-y-8">
          {byPlatform.map(([platform, list]) => (
            <section key={platform} aria-label={platform}>
              <h2 className="mb-2 text-[15px] font-semibold">{platform} <span className="font-normal text-slate">{list.length}</span></h2>
              <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
                {list.map(a => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3">
                    <div className="min-w-[200px] flex-1">
                      <button onClick={() => nav(`/items?open=${a.id}`)} className="cursor-pointer font-medium hover:text-pine">{a.name}</button>
                      <div className="text-[13px] text-slate">{[a.custom.handle && `@${clean(a.custom.handle)}`, a.client || null].filter(Boolean).join(' · ') || 'No handle'}</div>
                    </div>
                    <span className="flex items-center gap-2 text-[13px]"><StageDot stage={a.status} />{a.status}</span>
                    <span className="w-32 whitespace-nowrap text-right text-[13px] text-slate">{a.custom.followers ? `${Number(a.custom.followers).toLocaleString('en-IN')} followers` : ''}</span>
                    <span className="w-40 text-right"><FollowUp d={a.nextFollowUp} /></span>
                    {a.link ? <a href={a.link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${a.name}`} className="text-slate hover:text-pine"><ExternalLink size={15} /></a> : <span className="w-[15px]" />}
                  </li>))}
              </ul>
            </section>))}
        </div>)}
      <p className="mt-10 max-w-xl text-[13px] text-slate">Followers on accounts in your list update by themselves when the same handle is connected above. Others, like X, stay as you enter them.</p>
      <AddAccount open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); }} />
    </div>
  );
}

function AddAccount({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ platform: 'Instagram', handle: '', owner: '', followers: '', link: '' }), [err, setErr] = useState('');
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const add = useMutation({
    mutationFn: () => api('/items', 'POST', { typeId: 'social-account', name: `${f.platform} · ${clean(f.handle)}`, client: f.owner,
      link: f.link || PLATFORMS[f.platform](clean(f.handle)), custom: { platform: f.platform, handle: clean(f.handle), ...(f.followers ? { followers: f.followers } : {}) } }),
    onSuccess: () => { setF({ platform: 'Instagram', handle: '', owner: '', followers: '', link: '' }); setErr(''); onDone(); }, onError: e => setErr(errMsg(e)),
  });
  return (
    <Modal open={open} onClose={onClose} title="Add social account">
      <form className="space-y-3.5" onSubmit={e => { e.preventDefault(); add.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <Label text="Platform"><Select value={f.platform} onChange={set('platform')}>{Object.keys(PLATFORMS).map(p => <option key={p}>{p}</option>)}</Select></Label>
          <Label text="Handle"><Input autoFocus required placeholder="@yourbrand" value={f.handle} onChange={set('handle')} /></Label>
        </div>
        <Label text="Belongs to (optional)"><Input placeholder="Your brand or a client’s name" value={f.owner} onChange={set('owner')} /></Label>
        <div className="grid grid-cols-2 gap-3">
          <Label text="Followers (optional)"><Input type="number" min={0} value={f.followers} onChange={set('followers')} /></Label>
          <Label text="Profile link (optional)"><Input type="url" placeholder="Filled in for you" value={f.link} onChange={set('link')} /></Label>
        </div>
        <p className="text-[13px] text-slate">Open the account afterwards to set a reminder date, add notes or log a call.</p>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={add.isPending}>Add account</Button></div>
      </form>
    </Modal>
  );
}
