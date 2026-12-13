import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BriefcaseBusiness, CalendarCheck, Gem, Globe, Landmark, KeyRound, AtSign, Mail as MailIcon, UserPlus, Briefcase, ReceiptText, FileText, ChartColumn, Sparkles, Layers, ListTree, Settings as Cog } from 'lucide-react';
import { api } from './api';
import { Button, cx, errMsg } from './ui';
import { useSpotlight } from './fx';
import { ProfileMenu, TopBar } from './shell';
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
import Jobs from './pages/Jobs';

const nav = [
  { to: '/', label: 'Today', icon: CalendarCheck, end: true },
  { to: '/gemini', label: 'Ask Gemini', icon: Sparkles },
  { to: '/leads', label: 'Leads', icon: UserPlus },
  { to: '/jobs', label: 'Job applications', icon: BriefcaseBusiness },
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
  const title = pathname === '/' ? 'Dashboard' : nav.find(n => n.to === pathname)?.label ?? 'Shivam-CRM';
  const side = ({ isActive }: { isActive: boolean }) => cx('jitter flex items-center gap-3 rounded-xl border px-3 py-2 text-[14px] transition-all duration-200',
    isActive ? 'border-saffron/50 bg-saffron/10 font-medium text-ink shadow-[0_0_18px_-6px_var(--color-saffron)]' : 'border-transparent text-slate hover:translate-x-1 hover:bg-wash hover:text-ink');
  const lock = async () => { await api('/auth/logout', 'POST'); qc.clear(); go('/'); qc.invalidateQueries({ queryKey: ['auth'] }); };
  return (
    <Routes>
      <Route path="/invoice/:id" element={<InvoiceView />} />
      <Route path="/quote/:id" element={<InvoiceView quote />} />
      <Route path="*" element={
        <div className="flex h-full">
          <aside className="no-print hidden w-[232px] shrink-0 flex-col border-r border-line bg-side md:flex">
            <div className="flex items-center gap-2.5 border-b border-line px-5 py-[17px]">
              <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-amber-300 to-orange-500 text-white shadow-lg" aria-hidden><Gem size={19} /></span>
              <span className="serif text-[26px] leading-none">Shivam-CRM</span></div>
            <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-4" aria-label="Main">
              {links.map(n => (
                <NavLink key={n.to} to={n.to} end={n.end} className={p => cx(side(p), n.to === '/settings' && 'mt-auto')}>
                  <n.icon size={18} strokeWidth={1.75} />{n.label}
                </NavLink>))}
            </nav>
            <div className="border-t border-line p-3"><ProfileMenu onLock={lock} footer /></div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar title={title} pages={links} onLock={lock} />
            <nav className="no-print flex gap-1 overflow-x-auto border-b border-line bg-side px-3 py-2 md:hidden" aria-label="Main">
              {links.map(n => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('jitter flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px]', isActive ? 'bg-pine-soft font-medium text-pine' : 'text-slate')}><n.icon size={14} />{n.label}</NavLink>)}
            </nav>
            <main className="min-h-0 flex-1 overflow-y-auto px-5 py-8 md:px-10">
              {/* Keyed by address, so each screen animates in. */}
              <div key={pathname} className="page mx-auto max-w-[1180px]">
                <Routes>
                  <Route path="/" element={<Today />} />
                  <Route path="/gemini" element={<Assistant />} />
                  <Route path="/leads" element={<Leads />} />
                  <Route path="/jobs" element={<Jobs />} />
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
