// Write a WhatsApp or email message to a lead. The CRM only opens it; you read it and press send yourself.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Item } from '../api';
import { Button, Input, Label, Modal, Select, Textarea, errMsg } from '../ui';

export type Channel = 'WhatsApp' | 'Email';
type Templates = { noSite: string; site: string; subject: string; followUp: string };
export const sendHref = (channel: Channel, phone: string, to: string, subject: string, text: string) => channel === 'WhatsApp'
  ? `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`
  // Gmail's web compose link doesn't work well on phones, so they get the mail app.
  : /Android|iPhone|iPad/i.test(navigator.userAgent) ? `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`
  : `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

// wa.me wants the country code and no symbols. Ten-digit Indian mobiles get 91; landlines get no button.
export function waNumber(phone = '') {
  const first = phone.split(/[,/]/)[0].trim();
  let d = first.replace(/\D/g, '').replace(/^00/, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10 && !first.startsWith('+')) return /^[6-9]/.test(d) ? '91' + d : '';
  if (d.startsWith('91')) return /^91[6-9]\d{9}$/.test(d) ? d : '';
  return first.startsWith('+') && d.length >= 8 && d.length <= 15 ? d : '';
}
const fill = (t: string, i: Item) => t.replaceAll('{name}', i.name).replaceAll('{city}', i.custom.city || 'your city');

export default function Compose({ target, onClose }: { target: { lead: Item; channel: Channel; extra?: string } | null; onClose: () => void }) {
  return (
    <Modal open={!!target} onClose={onClose} title={target ? `${target.channel} to ${target.lead.name}` : ''} wide>
      {target && <Form key={target.lead.id + target.channel} {...target} onClose={onClose} />}
    </Modal>
  );
}

function Form({ lead, channel, extra, onClose }: { lead: Item; channel: Channel; extra?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const templates = useQuery({ queryKey: ['outreach'], queryFn: () => api<Templates>('/leads/outreach') });
  const which = lead.status !== 'New' ? 'followUp' : lead.custom.website ? 'site' : 'noSite';
  const [text, setText] = useState(''), [subject, setSubject] = useState('');
  const [mark, setMark] = useState(true), [saved, setSaved] = useState(false), [err, setErr] = useState('');
  useEffect(() => { if (templates.data) { setText(fill(templates.data[which], lead) + (extra ? `\n\n${extra}` : '')); setSubject(fill(templates.data.subject, lead)); } }, [templates.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const to = lead.custom.email ?? '';
  const ai = useQuery({ queryKey: ['draft-options'], queryFn: () => api<{ gemini: boolean; claude: boolean }>('/leads/draft-options') }).data;
  const [provider, setProvider] = useState(''), [language, setLanguage] = useState('English'), [writing, setWriting] = useState(false);
  const use = provider || (ai?.gemini ? 'gemini' : ai?.claude ? 'claude' : '');
  const draft = async () => {
    setWriting(true); setErr('');
    try {
      const r = await api<{ subject: string; message: string }>(`/leads/${lead.id}/draft`, 'POST', { provider: use, channel, language, points: extra ?? '' });
      setText(r.message); if (r.subject) setSubject(r.subject); setSaved(false);
    } catch (x) { setErr(errMsg(x)); }
    setWriting(false);
  };
  const href = sendHref(channel, lead.custom.phone ?? '', to, subject, text);

  const opened = async () => {
    if (!mark) return onClose();
    try {
      await api(`/leads/${lead.id}/contacted`, 'POST', { kind: channel, text });
      qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); qc.invalidateQueries({ queryKey: ['item', lead.id] });
      onClose();
    } catch (x) { setErr(errMsg(x)); }
  };
  // Keeps {name} and {city} as blanks so the saved wording works for the next lead.
  const saveWording = async () => {
    if (!templates.data) return;
    const blankOut = (s: string) => { const n = s.replaceAll(lead.name, '{name}'); return lead.custom.city ? n.replaceAll(lead.custom.city, '{city}') : n; };
    try {
      await api('/leads/outreach', 'PUT', { ...templates.data, [which]: blankOut(text), subject: blankOut(subject) });
      await templates.refetch(); setSaved(true);
    } catch (x) { setErr(errMsg(x)); }
  };

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-slate">To {channel === 'WhatsApp' ? lead.custom.phone : to}</p>
      {ai && (use ? <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Language" className="w-auto" value={language} onChange={e => setLanguage(e.target.value)}><option>English</option><option>Hinglish</option><option>Hindi</option></Select>
        {ai.gemini && ai.claude && <Select aria-label="AI" className="w-auto" value={use} onChange={e => setProvider(e.target.value)}><option value="gemini">Gemini</option><option value="claude">Claude</option></Select>}
        <Button type="button" onClick={draft} disabled={writing}>{writing ? 'Writing…' : `Write with ${use === 'gemini' ? 'Gemini' : 'Claude'}`}</Button>
        <span className="text-[12.5px] text-slate">Check it before you send.</span></div>
        : <p className="text-[13px] text-slate">To have AI write this, add a Gemini key under Leads, Find new leads, or a Claude key under Ask Claude.</p>)}
      {channel === 'Email' && <Label text="Subject"><Input value={subject} onChange={e => setSubject(e.target.value)} /></Label>}
      <Label text="Message"><Textarea rows={7} value={text} onChange={e => { setText(e.target.value); setSaved(false); }} /></Label>
      {!extra && <button type="button" onClick={saveWording} className="cursor-pointer text-[13px] text-pine underline">
        {saved ? 'Saved' : which === 'followUp' ? 'Save as my usual follow-up' : `Save as my usual message for businesses ${which === 'site' ? 'with' : 'without'} a website`}</button>}
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={mark} onChange={e => setMark(e.target.checked)} />Mark as contacted and remind me in 3 days</label>
      {err && <p role="alert" className="text-brick">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>Cancel</Button>
        {text
          ? <a href={href} target="_blank" rel="noopener noreferrer" onClick={opened} className="inline-flex h-8 items-center rounded-md bg-pine px-3 text-[13px] font-medium text-white">Open in {channel === 'WhatsApp' ? 'WhatsApp' : 'Gmail'}</a>
          : <Button variant="primary" disabled>Open in {channel === 'WhatsApp' ? 'WhatsApp' : 'Gmail'}</Button>}
      </div>
    </div>
  );
}
