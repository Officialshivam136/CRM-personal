import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Globe, Landmark, KeyRound, AtSign, Mail as MailIcon, UserPlus, Briefcase, ReceiptText, FileText, ChartColumn, Sparkles, Layers, ListTree, LockKeyhole, Settings as Cog } from 'lucide-react';
import { api } from './api';
import { Button, cx, errMsg } from './ui';
import { useSpotlight } from './fx';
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

// Colours for the sidebar icons, in the same order as the links.
const HUE = ['#4ade80', '#c4b5fd', '#fb7185', '#fbbf24', '#93c5fd', '#5eead4', '#facc15', '#fdba74', '#67e8f9', '#f9a8d4', '#a5b4fc', '#cbd5e1', '#d6d3d1', '#fcd34d', '#e2e8f0'];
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
  const qc = useQueryClient(), go = useNavigate(), { pathname } = useLocation();
  useSpotlight();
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
          <aside className="no-print hidden w-[228px] shrink-0 flex-col overflow-y-auto bg-gradient-to-b from-[#0c1a18] via-[#0e2b27] to-[#0f4c45] px-4 py-6 text-white/80 md:flex">
            <div className="flex items-center gap-2.5 px-1"><span className="float grid size-9 place-items-center rounded-xl bg-gradient-to-br from-amber-300 to-rose-400 text-[19px] shadow-lg" aria-hidden>🚀</span>
              <span className="serif text-[26px] leading-none text-white">Shivam-CRM</span></div>
            <nav className="mt-9 flex flex-col gap-0.5" aria-label="Main">
              {links.map(n => (
                <NavLink key={n.to} to={n.to} end={n.end}
                  className={({ isActive }) => cx('jitter flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-[14px] transition-all duration-200',
                    isActive ? 'translate-x-1 bg-white/15 font-medium text-white shadow-[inset_3px_0_0_#fbbf24]' : 'hover:translate-x-1 hover:bg-white/5 hover:text-white')}>
                  <span className="nav-ico" style={{ color: HUE[nav.indexOf(n)], background: `${HUE[nav.indexOf(n)]}22` }}><n.icon size={16} strokeWidth={2} /></span>{n.label}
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
              {links.map(n => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('jitter flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px]', isActive ? 'bg-pine-soft font-medium text-pine' : 'text-slate')}><n.icon size={14} />{n.label}</NavLink>)}
            </nav>
            <main className="min-h-0 flex-1 overflow-y-auto px-5 py-8 md:px-10">
              {/* Keyed by address, so each screen animates in. */}
              <div key={pathname} className="page mx-auto max-w-[1180px]">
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
