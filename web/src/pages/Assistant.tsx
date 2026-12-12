import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp } from 'lucide-react';
import { api, ApiError } from '../api';
import { Button, Input, Label, PageTitle, Textarea, cx, errMsg } from '../ui';

type Msg = { role: 'user' | 'assistant'; content: string; actions?: string[] };
const EXAMPLES = ['Which leads need a follow-up this week?', 'Add a lead: Ravi Traders wants a website, about ₹25,000.', 'Which invoices are unpaid?'];

export default function Assistant() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ['assistant'], queryFn: () => api<{ source: 'saved' | 'computer' | null; model: string }>('/assistant') });
  // Kept for this browser tab only, so moving between pages doesn't lose the conversation.
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem('chat') ?? '[]'); } catch { return []; } });
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [key, setKey] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { sessionStorage.setItem('chat', JSON.stringify(msgs)); end.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy]);

  const send = async (t: string) => {
    if (!t.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: t.trim() }];
    setMsgs(next); setText(''); setErr(''); setBusy(true);
    try {
      const r = await api<{ reply: string; actions: string[] }>('/assistant/chat', 'POST', { messages: next.slice(-20).map(m => ({ role: m.role, content: m.content })) });
      setMsgs([...next, { role: 'assistant', content: r.reply, actions: r.actions }]);
      if (r.actions.length) qc.invalidateQueries();
    } catch (e) {
      const done = e instanceof ApiError ? (e.data.actions as string[] | undefined) ?? [] : [];
      setErr(errMsg(e) + (done.length ? ` Before failing it did this: ${done.join(', ')}.` : ''));
      if (done.length) qc.invalidateQueries();
    } finally { setBusy(false); }
  };
  const saveKey = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    try { await api('/assistant/key', 'PUT', { apiKey: key }); setKey(''); qc.invalidateQueries({ queryKey: ['assistant'] }); } catch (x) { setErr(errMsg(x)); } };

  if (!st.data) return <p className="text-slate">{st.error ? errMsg(st.error) : 'Loading…'}</p>;
  return (
    <div className="max-w-2xl">
      <PageTitle title="Ask Claude" sub="Claude can read and update your leads, records, services and invoices. It can’t see the vault or your mail, and it can’t delete."
        action={msgs.length > 0 && <Button onClick={() => { setMsgs([]); setErr(''); }}>New chat</Button>} />
      {!st.data.source ? (
        <form onSubmit={saveKey} className="space-y-3">
          <p>Paste a Claude API key from <a className="text-pine underline" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>. It is stored encrypted on this computer.</p>
          <p className="text-slate">API use is billed separately from a Claude subscription, and what you ask, plus the records Claude reads, is sent to Anthropic.</p>
          <Label text="API key"><Input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} required /></Label>
          {err && <p role="alert" className="text-brick">{err}</p>}
          <Button variant="primary">Connect Claude</Button>
        </form>
      ) : (
        <>
          {!msgs.length && <div className="mb-4 flex flex-col items-start gap-2">{EXAMPLES.map(x => <Button key={x} onClick={() => send(x)}>{x}</Button>)}</div>}
          <div className="mb-4 space-y-3" aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={cx('w-fit max-w-[90%] rounded-lg px-4 py-2.5', m.role === 'user' ? 'ml-auto bg-pine text-white' : 'border border-line bg-paper')}>
                <div className="whitespace-pre-wrap">{m.content}</div>
                {!!m.actions?.length && <div className="mt-2 border-t border-line pt-1.5 text-[12.5px] text-slate">{m.actions.join(', ')}</div>}
              </div>))}
            {busy && <p className="text-slate">Claude is working…</p>}
            {err && <p role="alert" className="text-brick">{err}</p>}
            <div ref={end} />
          </div>
          <form onSubmit={e => { e.preventDefault(); send(text); }} className="flex items-end gap-2">
            <Textarea rows={2} aria-label="Message Claude" placeholder="Ask about your CRM, or tell Claude what to add" value={text} onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} />
            <Button variant="primary" className="h-10" aria-label="Send" disabled={busy || !text.trim()}><ArrowUp size={16} /></Button>
          </form>
          {st.data.source === 'saved' && <button className="mt-3 cursor-pointer text-[13px] text-slate underline" onClick={async () => { if (confirm('Remove the saved API key?')) { await api('/assistant/key', 'DELETE'); qc.invalidateQueries({ queryKey: ['assistant'] }); } }}>Remove API key</button>}
        </>
      )}
    </div>
  );
}
