import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Globe, Landmark, KeyRound, AtSign, Mail as MailIcon, UserPlus, Briefcase, ReceiptText, FileText, ChartColumn, Sparkles, Layers, ListTree, LockKeyhole, Settings as Cog } from 'lucide-react';
import { api } from './api';
import { Button, cx, errMsg } from './ui';
import Login from './pages/Login';
import Today from './pages/Today';
import Items from './pages/Items';
import Types from './pages/Types';
import Hosting from './pages/Hosting';
import Social from './pages/Social';
import Leads from './pages/Leads';
import Services from './pages/Services';
import Invoices from './pages/Invoices';
import Assistant from './pages/Assistant';
import MailPage from './pages/Mail';
import Vault from './pages/Vault';
import Settings from './pages/Settings';
import InvoiceView from './pages/InvoiceView';
import Quotes from './pages/Quotes';
import Reports from './pages/Reports';

const nav = [
  { to: '/', label: 'Today', icon: CalendarCheck, end: true },
  { to: '/claude', label: 'Ask Claude', icon: Sparkles },
  { to: '/leads', label: 'Leads', icon: UserPlus },
  { to: '/services', label: 'Services', icon: Briefcase },
  { to: '/quotations', label: 'Quotations', icon: FileText },
  { to: '/invoices', label: 'Invoices', icon: ReceiptText },
  { to: '/income', label: 'Income', icon: ChartColumn },
  { to: '/items', label: 'Items', icon: Layers },
  { to: '/hosting', label: 'Hosting', icon: Globe },
  { to: '/social', label: 'Social', icon: AtSign },
  { to: '/mail', label: 'Mail', icon: MailIcon },
  { to: '/vault', label: 'Vault', icon: Landmark },
  { to: '/types', label: 'Types', icon: ListTree },
  { to: '/access', label: 'Claude access', icon: KeyRound },
  { to: '/settings', label: 'Settings', icon: Cog },
];

export default function App() {
  const qc = useQueryClient(), go = useNavigate();
  const status = useQuery({ queryKey: ['auth'], queryFn: () => api<{ configured: boolean; authenticated: boolean; setupToken?: boolean; remote?: boolean }>('/auth/status'), staleTime: 0 });
  if (status.isLoading) return null;
  // Without this, an unreachable server looks like a fresh install.
  if (!status.data) return <div className="p-10"><p className="mb-3">Can’t reach the CRM server.</p><Button onClick={() => status.refetch()}>Try again</Button>
    {status.error && <p className="mt-3 text-slate">{errMsg(status.error)}</p>}</div>;
  if (!status.data?.authenticated) return <Login configured={!!status.data?.configured} needsSetupToken={!!status.data?.setupToken} onDone={() => qc.invalidateQueries({ queryKey: ['auth'] })} />;

  // The vault, mail and keys open only on the computer itself.
  const links = status.data.remote ? nav.filter(n => !['/vault', '/mail', '/access'].includes(n.to)) : nav;
  const lock = async () => { await api('/auth/logout', 'POST'); qc.clear(); go('/'); qc.invalidateQueries({ queryKey: ['auth'] }); };
  return (
    <Routes>
      <Route path="/invoice/:id" element={<InvoiceView />} />
      <Route path="/quote/:id" element={<InvoiceView quote />} />
      <Route path="*" element={
        <div className="flex h-full">
          <aside className="no-print hidden w-[220px] shrink-0 flex-col overflow-y-auto bg-pine-deep px-4 py-6 text-white/80 md:flex">
            <div className="serif px-2 text-[28px] leading-none text-white">Shivam-CRM</div>
            <nav className="mt-9 flex flex-col gap-0.5" aria-label="Main">
              {links.map(n => (
                <NavLink key={n.to} to={n.to} end={n.end}
                  className={({ isActive }) => cx('flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[14px] transition-colors',
                    isActive ? 'bg-white/10 text-white' : 'hover:bg-white/5 hover:text-white')}>
                  <n.icon size={17} strokeWidth={1.75} />{n.label}
                </NavLink>))}
            </nav>
            <button onClick={lock} className="mt-auto flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[14px] hover:bg-white/5 hover:text-white">
              <LockKeyhole size={17} strokeWidth={1.75} />Lock
            </button>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="no-print flex items-center justify-between bg-pine-deep px-4 py-3 text-white md:hidden">
              <span className="serif text-2xl">Shivam-CRM</span><Button variant="ghost" className="text-white/80" onClick={lock}>Lock</Button>
            </header>
            <nav className="no-print flex gap-1 overflow-x-auto border-b border-line bg-paper px-3 py-2 md:hidden" aria-label="Main">
              {links.map(n => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('whitespace-nowrap rounded-md px-3 py-1.5 text-[13px]', isActive ? 'bg-pine-soft text-pine' : 'text-slate')}>{n.label}</NavLink>)}
            </nav>
            <main className="min-h-0 flex-1 overflow-y-auto px-5 py-8 md:px-10">
              <div className="mx-auto max-w-[1180px]">
                <Routes>
                  <Route path="/" element={<Today />} />
                  <Route path="/claude" element={<Assistant />} />
                  <Route path="/leads" element={<Leads />} />
                  <Route path="/services" element={<Services />} />
                  <Route path="/invoices" element={<Invoices />} />
                  <Route path="/quotations" element={<Quotes />} />
                  <Route path="/income" element={<Reports />} />
                  <Route path="/items" element={<Items />} />
                  <Route path="/hosting" element={<Hosting />} />
                  <Route path="/social" element={<Social />} />
                  <Route path="/mail" element={<MailPage />} />
                  <Route path="/vault" element={<Vault />} />
                  <Route path="/types" element={<Types />} />
                  <Route path="/access" element={<Settings tab="access" />} />
                  <Route path="/settings" element={<Settings tab="general" />} />
                  <Route path="*" element={<Navigate to="/" />} />
                </Routes>
              </div>
            </main>
          </div>
        </div>} />
    </Routes>
  );
}
