'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/utils/fetcher';
import { makeFmt } from '@/lib/utils/format';
import { cx, TONE } from '@/components/ui';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export default function AppProvider({ session, initialSettings, children }) {
  const [settings, setSettings] = useState(initialSettings);
  const [data, setData] = useState({ cameras: null, agent: null, mode: 'live', db: 'memory' });
  const [error, setError] = useState(null);
  const [toasts, setToasts] = useState([]);
  const prev = useRef(null), sref = useRef(settings);
  sref.current = settings;

  const toast = useCallback((msg, tone = 'accent') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-3), { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const d = await api('/api/cameras'), p = prev.current, n = sref.current.notifications;
      if (p && d.mode === 'live') {
        if (p.agent.status === 'online' && d.agent.status === 'offline' && n.agentOffline) toast('Local agent went offline', 'err');
        if (p.agent.status !== 'online' && d.agent.status === 'online' && n.recovery) toast('Local agent connection recovered', 'ok');
        if (d.agent.status === 'online') for (const c of d.cameras) {
          const o = p.cameras.find((x) => x.id === c.id);
          if (!o) continue;
          if (o.live.state === 'online' && c.live.state === 'offline' && n.cameraOffline) toast(`${c.name} went offline`, 'err');
          if (o.live.state === 'offline' && c.live.state === 'online' && n.recovery) toast(`${c.name} is back online`, 'ok');
        }
      }
      prev.current = d; setData(d); setError(null);
    } catch (e) { setError(e.message); }
  }, [toast]);

  useEffect(() => {
    refresh();
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
    const v = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [refresh]);

  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);

  const updateSettings = useCallback(async (patch) => { const r = await api('/api/settings', { method: 'PATCH', body: patch }); setSettings(r.settings); return r.settings; }, []);
  const fmt = useMemo(() => makeFmt(settings), [settings]);
  const value = useMemo(() => ({ session, settings, updateSettings, ...data, error, refresh, fmt, toast }), [session, settings, updateSettings, data, error, refresh, fmt, toast]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={cx('animate-up pointer-events-auto rounded-xl border bg-elev px-4 py-3 text-sm shadow-xl', TONE[t.tone])}>{t.msg}</div>)}
      </div>
    </Ctx.Provider>
  );
}
