'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, Video, Activity, Film, Settings, ShieldCheck, PanelLeftClose, PanelLeftOpen, Menu, X, LogOut, ChevronDown, ChevronRight, AlertTriangle, Database } from 'lucide-react';
import { useApp } from './AppProvider';
import { api } from '@/lib/utils/fetcher';
import useNow from '@/hooks/useNow';
import { systemStatus } from '@/lib/utils/status';
import { cx, DOT, TONE } from '@/components/ui';

const NAV = [['Overview', '/overview', LayoutDashboard], ['Cameras', '/cameras', Video], ['Activity', '/activity', Activity], ['Recordings', '/recordings', Film], ['Settings', '/settings', Settings]];

function Brand({ collapsed, settings }) {
  return (
    <Link href="/overview" className="flex items-center gap-3 px-2" aria-label="WATCHTOWER home">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent ring-1 ring-accent/30"><ShieldCheck className="h-5 w-5" /></span>
      {!collapsed && <span className="text-[15px] font-semibold tracking-[0.18em]">{settings.appName.toUpperCase()}</span>}
    </Link>
  );
}

function Sidebar({ collapsed, onNavigate, logout }) {
  const path = usePathname(), app = useApp(), st = systemStatus(app);
  return (
    <div className="flex h-full flex-col bg-bg2 p-3">
      <div className="py-3"><Brand collapsed={collapsed} settings={app.settings} /></div>
      <nav className="mt-4 flex-1 space-y-1" aria-label="Main">
        {NAV.map(([label, href, Icon]) => {
          const active = path === href || path.startsWith(href + '/');
          return (
            <Link key={href} href={href} onClick={onNavigate} title={collapsed ? label : undefined} aria-current={active ? 'page' : undefined}
              className={cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition', active ? 'bg-accent/10 text-accent ring-1 ring-accent/20' : 'text-ink2 hover:bg-white/5 hover:text-ink', collapsed && 'justify-center')}>
              <Icon className="h-[18px] w-[18px] shrink-0" />{!collapsed && label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-2 border-t border-line pt-3">
        <div className={cx('flex items-center gap-2 rounded-xl bg-card px-3 py-2 text-xs text-ink2', collapsed && 'justify-center px-0')} title={st.label}>
          <span className={cx('h-2 w-2 shrink-0 rounded-full', DOT[st.tone])} />{!collapsed && <span className="truncate">{st.label}</span>}
        </div>
        <div className={cx('flex items-center gap-2', collapsed && 'flex-col')}>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-elev text-sm font-semibold uppercase text-accent">{app.session.email[0]}</div>
          {!collapsed && <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{app.session.email}</p><p className="text-xs text-mute">Owner</p></div>}
          <button onClick={logout} aria-label="Log out" title="Log out" className="rounded-lg p-2 text-ink2 hover:bg-white/5 hover:text-err"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}

export default function Shell({ children }) {
  const path = usePathname(), router = useRouter(), app = useApp(), now = useNow(30000);
  const [collapsed, setCollapsed] = useState(false), [drawer, setDrawer] = useState(false), [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => { try { setCollapsed(localStorage.getItem('wt:collapsed') === '1'); } catch {} }, []);
  useEffect(() => { setDrawer(false); setMenu(false); }, [path]);
  useEffect(() => {
    const h = (e) => menuRef.current && !menuRef.current.contains(e.target) && setMenu(false);
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem('wt:collapsed', c ? '0' : '1'); } catch {} return !c; });
  const logout = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} router.replace('/login'); router.refresh(); };

  const seg = path.split('/')[1] || 'overview', title = NAV.find((n) => n[1] === '/' + seg)?.[0] || 'WATCHTOWER';
  const camName = seg === 'cameras' && path.split('/')[2] ? app.cameras?.find((c) => c.id === path.split('/')[2])?.name : null;
  const st = systemStatus(app);

  return (
    <div className="flex h-screen overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-bg">Skip to content</a>
      <aside className={cx('hidden shrink-0 border-r border-line transition-[width] duration-200 lg:block', collapsed ? 'w-[76px]' : 'w-64')}><Sidebar collapsed={collapsed} logout={logout} /></aside>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-black/70" onClick={() => setDrawer(false)} />
          <aside className="animate-up absolute inset-y-0 left-0 w-72 border-r border-line"><button onClick={() => setDrawer(false)} aria-label="Close menu" className="absolute right-3 top-4 rounded-lg p-1.5 text-ink2 hover:bg-white/5"><X className="h-5 w-5" /></button><Sidebar onNavigate={() => setDrawer(false)} logout={logout} /></aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur sm:px-6">
          <button onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-lg p-2 text-ink2 hover:bg-white/5 lg:hidden"><Menu className="h-5 w-5" /></button>
          <button onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="hidden rounded-lg p-2 text-ink2 hover:bg-white/5 lg:block">{collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}</button>
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-mute"><span>WATCHTOWER</span><ChevronRight className="h-3 w-3" /><span className={camName ? '' : 'text-ink2'}>{title}</span>{camName && <><ChevronRight className="h-3 w-3" /><span className="truncate text-ink2">{camName}</span></>}</nav>
            <h1 className="truncate text-base font-semibold leading-tight">{camName || title}</h1>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className={cx('hidden items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium sm:inline-flex', TONE[st.tone])}><span className={cx('h-1.5 w-1.5 rounded-full', DOT[st.tone])} />{st.label}</span>
            <div className="hidden text-right text-xs leading-tight md:block"><p className="font-medium">{now ? app.fmt.time(now) : '--:--'}</p><p className="text-mute">{now ? app.fmt.date(now) : ''}</p></div>
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} className="flex items-center gap-1.5 rounded-full border border-line bg-card py-1 pl-1 pr-2 hover:border-white/25">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-elev text-xs font-semibold uppercase text-accent">{app.session.email[0]}</span><ChevronDown className="h-3.5 w-3.5 text-ink2" />
              </button>
              {menu && (
                <div role="menu" className="animate-up absolute right-0 top-11 z-30 w-60 rounded-xl border border-line bg-elev p-1.5 shadow-2xl">
                  <p className="truncate px-3 py-2 text-xs text-ink2">{app.session.email}</p>
                  <Link role="menuitem" href="/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/5"><Settings className="h-4 w-4" />Settings</Link>
                  <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-err hover:bg-err/10"><LogOut className="h-4 w-4" />Log out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main id="main" className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-7xl space-y-4">
            {app.mode === 'demo' && <div className="flex items-center gap-2 rounded-xl border border-warn/30 bg-warn/10 px-4 py-2.5 text-sm text-warn"><AlertTriangle className="h-4 w-4 shrink-0" /><span><strong>DEMO MODE</strong> — camera states are samples. No real camera feed is connected.</span></div>}
            {app.db === 'memory' && <div className="flex items-center gap-2 rounded-xl border border-line bg-card px-4 py-2.5 text-sm text-ink2"><Database className="h-4 w-4 shrink-0" /><span>Supabase is not configured — changes are kept in server memory and may reset. See README.</span></div>}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
