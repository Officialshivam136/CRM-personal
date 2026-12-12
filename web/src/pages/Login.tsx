import { useState } from 'react';
import { api, ApiError } from '../api';
import { Button, Input, Label, errMsg } from '../ui';
import { DayArt } from '../fx';

export default function Login({ configured, needsSetupToken, onDone }: { configured: boolean; needsSetupToken?: boolean; onDone: () => void }) {
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [code, setCode] = useState(''), [askCode, setAskCode] = useState(false), [token, setToken] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!configured && pw !== pw2) return setErr('The two passwords don’t match.');
    setBusy(true);
    try { await api(configured ? '/auth/login' : '/auth/setup', 'POST', configured ? { password: pw, code: askCode ? code : undefined } : { password: pw, setupToken: token || undefined }); onDone(); }
    catch (x) { if (x instanceof ApiError && x.data.needsCode) setAskCode(true); setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="grid min-h-full md:grid-cols-[1.1fr_1fr]">
      <div className="hero hidden p-14 md:flex md:flex-col md:justify-between">
        <span className="serif text-[30px]">🚀 Shivam-CRM</span>
        <DayArt />
        <p className="serif max-w-[18ch] text-[54px] leading-[1.05] text-white/95">Everything you run, in one quiet place.</p>
      </div>
      <div className="flex items-center justify-center p-8">
        <form onSubmit={submit} className="page w-full max-w-sm space-y-4">
          <h1 className="serif text-[34px] leading-tight">{configured ? <>Welcome back <span className="wave">👋</span></> : 'Set your password'}</h1>
          {!configured && <p className="text-slate">This password unlocks Shivam-CRM. Use at least 10 characters. It can’t be recovered if you forget it.</p>}
          <Label text="Password"><Input type="password" autoFocus autoComplete={configured ? 'current-password' : 'new-password'} value={pw} onChange={e => setPw(e.target.value)} required /></Label>
          {askCode && <Label text="Authenticator code or recovery code"><Input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} required /></Label>}
          {!configured && needsSetupToken && <Label text="Setup token (from your server settings)"><Input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} required /></Label>}
          {!configured && <Label text="Confirm password"><Input type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} required /></Label>}
          {err && <p role="alert" className="text-brick">{err}</p>}
          <Button variant="primary" className="h-10 w-full" disabled={busy}>{configured ? 'Unlock' : 'Create password'}</Button>
        </form>
      </div>
    </div>
  );
}
