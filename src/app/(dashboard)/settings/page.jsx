'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { SlidersHorizontal, Video, Lock, Radio, Bell, Check, Copy, LogOut } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import { api } from '@/lib/utils/fetcher';
import { Card, Button, Field, Toggle, Badge, PageHeader, inputCls, cx } from '@/components/ui';

const TABS = [['general', 'General', SlidersHorizontal], ['cameras', 'Cameras', Video], ['security', 'Security', Lock], ['agent', 'Agent', Radio], ['notifications', 'Notifications', Bell]];
const TZ_FALLBACK = ['UTC', 'Asia/Karachi', 'Europe/London', 'America/New_York', 'Asia/Dubai'];

function useSave(updateSettings, toast) {
  const [busy, setBusy] = useState(false), [errs, setErrs] = useState({});
  const save = async (patch) => {
    setBusy(true); setErrs({});
    try { await updateSettings(patch); toast('Settings saved', 'ok'); } catch (e) { setErrs(e.fields || { body: e.message }); toast(e.message, 'err'); }
    setBusy(false);
  };
  return { busy, errs, save };
}
const Row = ({ title, text, children }) => <div className="flex items-center justify-between gap-4 py-3.5"><div><p className="text-sm font-medium">{title}</p>{text && <p className="text-xs text-ink2">{text}</p>}</div>{children}</div>;
const Sel = ({ value, onChange, options, ...p }) => <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} {...p}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;

function General({ s, save, busy, errs }) {
  const [f, setF] = useState({ appName: s.appName, theme: s.theme, timeFormat: s.timeFormat, dateFormat: s.dateFormat, timeZone: s.timeZone });
  const zones = useMemo(() => { const z = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : TZ_FALLBACK; return z.includes('UTC') ? z : ['UTC', ...z]; }, []);
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(f); }} className="grid gap-4 sm:grid-cols-2">
      <Field label="Application name" error={errs.appName}>{(id) => <input id={id} className={inputCls} value={f.appName} maxLength={30} onChange={(e) => setF({ ...f, appName: e.target.value })} />}</Field>
      <Field label="Theme" error={errs.theme}>{(id) => <Sel id={id} value={f.theme} onChange={(v) => setF({ ...f, theme: v })} options={[['dark', 'Dark'], ['midnight', 'Midnight (deeper black)']]} />}</Field>
      <Field label="Time format">{(id) => <Sel id={id} value={f.timeFormat} onChange={(v) => setF({ ...f, timeFormat: v })} options={[['24h', '24-hour'], ['12h', '12-hour']]} />}</Field>
      <Field label="Date format">{(id) => <Sel id={id} value={f.dateFormat} onChange={(v) => setF({ ...f, dateFormat: v })} options={[['DD/MM/YYYY', 'DD/MM/YYYY'], ['MM/DD/YYYY', 'MM/DD/YYYY'], ['YYYY-MM-DD', 'YYYY-MM-DD']]} />}</Field>
      <div className="sm:col-span-2"><Field label="Time zone" error={errs.timeZone}>{(id) => <Sel id={id} value={f.timeZone} onChange={(v) => setF({ ...f, timeZone: v })} options={zones.map((z) => [z, z])} />}</Field></div>
      <div className="sm:col-span-2"><Button variant="primary" type="submit" loading={busy}>Save general settings</Button></div>
    </form>
  );
}

function CameraSettings({ s, save, busy, errs, cameras, refresh, toast }) {
  const [rc, setRc] = useState(s.reconnect), [q, setQ] = useState(s.streamQuality), [names, setNames] = useState({}), [nb, setNb] = useState(false);
  const saveNames = async () => {
    setNb(true);
    try { for (const [id, name] of Object.entries(names)) await api(`/api/cameras/${id}`, { method: 'PATCH', body: { name } }); setNames({}); await refresh(); toast('Camera names saved', 'ok'); } catch (e) { toast(e.message, 'err'); }
    setNb(false);
  };
  return (
    <div className="space-y-8">
      <section><h3 className="mb-3 font-medium">Camera names</h3>
        <div className="grid gap-3 sm:grid-cols-2">{cameras?.map((c) => <Field key={c.id} label={`${c.model} · ${c.local_ip}`}>{(id) => <input id={id} className={inputCls} maxLength={60} value={names[c.id] ?? c.name} onChange={(e) => setNames({ ...names, [c.id]: e.target.value })} />}</Field>)}</div>
        <div className="mt-3 flex flex-wrap gap-2"><Button variant="primary" loading={nb} disabled={!Object.keys(names).length} onClick={saveNames}>Save names</Button><Link href="/cameras"><Button>Connection configuration (IP, endpoint)</Button></Link></div>
      </section>
      <section><h3 className="mb-1 font-medium">Reconnection & quality</h3>
        <div className="divide-y divide-line">
          <Row title="Auto-reconnect" text="Retry a dropped stream automatically"><Toggle checked={rc.auto} onChange={(v) => setRc({ ...rc, auto: v })} label="Auto-reconnect" /></Row>
          <Row title="Retry interval (seconds)" text="2–60"><input type="number" min={2} max={60} aria-label="Retry interval" className={cx(inputCls, 'w-24')} value={rc.intervalSec} onChange={(e) => setRc({ ...rc, intervalSec: Number(e.target.value) })} /></Row>
          <Row title="Max attempts" text="0–20 before giving up"><input type="number" min={0} max={20} aria-label="Max attempts" className={cx(inputCls, 'w-24')} value={rc.maxAttempts} onChange={(e) => setRc({ ...rc, maxAttempts: Number(e.target.value) })} /></Row>
          <Row title="Stream quality" text="Sent to the stream as ?quality= (if the agent supports it)"><Sel value={q} onChange={setQ} options={[['auto', 'Auto'], ['low', 'Low (save bandwidth)'], ['high', 'High']]} aria-label="Stream quality" /></Row>
        </div>
        {errs.reconnect && <p role="alert" className="mt-2 text-xs text-err">{errs.reconnect}</p>}
        <Button className="mt-3" variant="primary" loading={busy} onClick={() => save({ reconnect: rc, streamQuality: q })}>Save</Button>
      </section>
    </div>
  );
}

function Security({ session, toast }) {
  const [info, setInfo] = useState(null), [f, setF] = useState({ current: '', next: '' }), [errs, setErrs] = useState({}), [hash, setHash] = useState(''), [busy, setBusy] = useState(false);
  const { fmt } = useApp();
  useEffect(() => { api('/api/auth/session').then(setInfo).catch(() => {}); }, []);
  const gen = async (e) => {
    e.preventDefault(); setBusy(true); setErrs({}); setHash('');
    try { setHash((await api('/api/auth/password', { method: 'POST', body: f })).hash); setF({ current: '', next: '' }); } catch (x) { setErrs(x.fields || { current: x.message }); }
    setBusy(false);
  };
  const logout = async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); window.location.href = '/login'; };
  const C = info?.config;
  return (
    <div className="space-y-8">
      <section><h3 className="mb-2 font-medium">Session</h3>
        <dl className="divide-y divide-line text-sm"><Row title="Signed in as">{session.email}</Row><Row title="Session started">{info ? fmt.dateTime(info.issuedAt) : '…'}</Row><Row title="Session expires">{info ? fmt.dateTime(info.expiresAt) : '…'}</Row></dl>
        <Button className="mt-3" variant="danger" onClick={logout}><LogOut className="h-4 w-4" />Log out of this session</Button>
      </section>
      <section><h3 className="mb-2 font-medium">Configuration status</h3>
        <div className="flex flex-wrap gap-2">{C ? [['Authentication', C.auth], ['Agent token', C.agentToken], ['Database', C.database === 'supabase'], ['Demo mode off', !C.demo]].map(([k, v]) => <Badge key={k} tone={v ? 'ok' : 'warn'} dot>{k}: {v ? 'OK' : 'needs attention'}</Badge>) : '…'}</div>
      </section>
      <section><h3 className="mb-1 font-medium">Change password</h3>
        <p className="mb-3 text-sm text-ink2">The password hash lives in the <code>AUTH_PASSWORD_HASH</code> environment variable (Vercel has no writable store). Verify your current password to generate a new hash, then update the variable and redeploy.</p>
        <form onSubmit={gen} className="grid gap-3 sm:grid-cols-2">
          <Field label="Current password" error={errs.current}>{(id) => <input id={id} type="password" autoComplete="current-password" className={inputCls} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />}</Field>
          <Field label="New password (10+ chars)" error={errs.next}>{(id) => <input id={id} type="password" autoComplete="new-password" className={inputCls} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />}</Field>
          <div className="sm:col-span-2"><Button type="submit" loading={busy}>Generate new hash</Button></div>
        </form>
        {hash && <div className="mt-3 rounded-xl border border-line bg-bg2 p-3"><p className="mb-1.5 text-xs text-ink2">Set as AUTH_PASSWORD_HASH (in .env.local escape each $ as \$):</p><code className="block break-all text-xs text-accent">{hash}</code><Button size="sm" className="mt-2" onClick={() => navigator.clipboard?.writeText(hash).then(() => toast('Hash copied', 'ok'))}><Copy className="h-3.5 w-3.5" />Copy</Button></div>}
      </section>
    </div>
  );
}

function AgentSettings({ s, save, busy, errs }) {
  const { agent, mode, fmt } = useApp(), [f, setF] = useState({ agentName: s.agentName, agentEndpoint: s.agentEndpoint }), [t, setT] = useState(null), [tb, setTb] = useState(false);
  const test = async () => { setTb(true); try { setT(await api('/api/agent/test', { method: 'POST' })); } catch (e) { setT({ ok: false, message: e.message }); } setTb(false); };
  const tone = agent?.status === 'online' ? 'ok' : agent?.status === 'demo' ? 'warn' : 'err';
  return (
    <div className="space-y-6">
      <dl className="divide-y divide-line text-sm">
        <Row title="Connection status"><Badge tone={tone} dot>{(agent?.status || 'checking').replace('_', ' ')}{mode === 'demo' ? ' (demo)' : ''}</Badge></Row>
        <Row title="Agent identifier">{agent?.id || '—'}</Row><Row title="Agent version">{agent?.version || '—'}</Row>
        <Row title="Last heartbeat">{agent?.lastHeartbeat ? `${fmt.dateTime(agent.lastHeartbeat)} (${fmt.rel(agent.lastHeartbeat)})` : 'Never'}</Row>
      </dl>
      <form onSubmit={(e) => { e.preventDefault(); save(f); }} className="grid gap-4 sm:grid-cols-2">
        <Field label="Display name" error={errs.agentName}>{(id) => <input id={id} className={inputCls} maxLength={40} value={f.agentName} onChange={(e) => setF({ ...f, agentName: e.target.value })} />}</Field>
        <Field label="Agent endpoint (optional)" error={errs.agentEndpoint} hint="Public https:// URL exposing GET /health. Leave empty to rely on heartbeats.">{(id, bad) => <input id={id} className={cx(inputCls, bad && 'border-err/60')} placeholder="https://agent.example.com" value={f.agentEndpoint} onChange={(e) => setF({ ...f, agentEndpoint: e.target.value })} />}</Field>
        <div className="flex flex-wrap gap-2 sm:col-span-2"><Button variant="primary" type="submit" loading={busy}>Save agent settings</Button><Button type="button" loading={tb} onClick={test}>Test connection</Button></div>
      </form>
      {t && <p role="status" className={`rounded-xl border px-3.5 py-2.5 text-sm ${t.ok ? 'border-ok/30 bg-ok/10 text-ok' : 'border-warn/30 bg-warn/10 text-warn'}`}>{t.message}</p>}
    </div>
  );
}

function Notifications({ s, save, busy }) {
  const [n, setN] = useState(s.notifications);
  return (
    <div>
      <p className="mb-2 text-sm text-ink2">Shown as in-app alerts while WATCHTOWER is open.</p>
      <div className="divide-y divide-line">
        {[['cameraOffline', 'Camera offline', 'A camera that was online goes offline'], ['agentOffline', 'Agent offline', 'The local agent stops sending heartbeats'], ['recovery', 'Connection recovery', 'A camera or the agent comes back online']].map(([k, t, d]) => <Row key={k} title={t} text={d}><Toggle checked={n[k]} onChange={(v) => setN({ ...n, [k]: v })} label={t} /></Row>)}
      </div>
      <Button className="mt-3" variant="primary" loading={busy} onClick={() => save({ notifications: n })}><Check className="h-4 w-4" />Save notifications</Button>
    </div>
  );
}

export default function SettingsPage() {
  const app = useApp(), { settings, updateSettings, toast, cameras, refresh, session } = app;
  const [tab, setTab] = useState('general'), { busy, errs, save } = useSave(updateSettings, toast);
  return (
    <>
      <PageHeader title="Settings" text="Everything here is saved and takes effect immediately." />
      <div role="tablist" aria-label="Settings sections" className="mb-4 flex gap-1 overflow-x-auto rounded-2xl border border-line bg-card p-1.5">
        {TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx('flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm transition', tab === k ? 'bg-accent/10 text-accent' : 'text-ink2 hover:text-ink')}><I className="h-4 w-4" />{l}</button>)}
      </div>
      <Card className="p-5 sm:p-6" role="tabpanel">
        {tab === 'general' && <General s={settings} save={save} busy={busy} errs={errs} />}
        {tab === 'cameras' && <CameraSettings s={settings} save={save} busy={busy} errs={errs} cameras={cameras} refresh={refresh} toast={toast} />}
        {tab === 'security' && <Security session={session} toast={toast} />}
        {tab === 'agent' && <AgentSettings s={settings} save={save} busy={busy} errs={errs} />}
        {tab === 'notifications' && <Notifications s={settings} save={save} busy={busy} />}
      </Card>
    </>
  );
}
