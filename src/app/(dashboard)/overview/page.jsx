'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Video, Wifi, WifiOff, ShieldCheck } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import useNow from '@/hooks/useNow';
import CameraCard from '@/components/cameras/CameraCard';
import ActivityList from '@/components/dashboard/ActivityList';
import { api } from '@/lib/utils/fetcher';
import { systemStatus } from '@/lib/utils/status';
import { Card, Skeleton, ErrorState, EmptyState, Badge, DOT, cx } from '@/components/ui';

function Stat({ icon: Icon, label, value, text, tone = 'neutral' }) {
  return (
    <Card className="animate-up relative overflow-hidden p-5">
      <span className={cx('absolute inset-x-0 top-0 h-0.5', DOT[tone])} />
      <div className="flex items-center justify-between text-sm text-ink2"><span>{label}</span><Icon className="h-4 w-4" /></div>
      <p className="mt-3 text-3xl font-semibold tracking-tight">{value}</p><p className="mt-1 text-xs text-mute">{text}</p>
    </Card>
  );
}

export default function Overview() {
  const app = useApp(), { cameras, agent, mode, error, refresh, fmt } = app, now = useNow(60000);
  const [acts, setActs] = useState(null);
  useEffect(() => { api('/api/activity?pageSize=6').then((r) => setActs(r.items)).catch(() => setActs([])); }, []);

  if (error && !cameras) return <ErrorState message={error} onRetry={refresh} />;
  const st = systemStatus(app);
  const total = cameras?.length ?? 0, on = cameras?.filter((c) => c.live.state === 'online').length ?? 0;
  const off = cameras?.filter((c) => c.enabled && c.live.state === 'offline').length ?? 0;
  const msg = !cameras ? 'Checking your cameras…' : mode === 'demo' ? 'Demo mode is on — states shown are samples.' : agent.status === 'online' ? `${on} of ${total} camera${total === 1 ? '' : 's'} online.` : agent.status === 'not_registered' ? 'No local agent has connected yet, so live status is unavailable.' : 'The local agent is offline, so live status is unavailable.';

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-tight">{now ? fmt.greeting(now) : 'Welcome'}, welcome back.</h1><p className="mt-1 text-sm text-ink2">{msg}</p></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {!cameras ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />) : <>
          <Stat icon={Video} label="Total Cameras" value={total} text="Configured in WATCHTOWER" tone="accent" />
          <Stat icon={Wifi} label="Cameras Online" value={on} text="Reported by the local agent" tone={on ? 'ok' : 'neutral'} />
          <Stat icon={WifiOff} label="Cameras Offline" value={off} text="Enabled but not reachable" tone={off ? 'err' : 'neutral'} />
          <Stat icon={ShieldCheck} label="System Status" value={<span className="text-xl">{st.label}</span>} text={agent?.lastHeartbeat ? `Last heartbeat ${fmt.rel(agent.lastHeartbeat)}` : 'No heartbeat received'} tone={st.tone} />
        </>}
      </div>
      <section aria-labelledby="live">
        <div className="mb-3 flex items-center justify-between"><h2 id="live" className="text-lg font-semibold">Live cameras</h2><Link href="/cameras" className="text-sm text-accent hover:underline">Manage</Link></div>
        {!cameras ? <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>
          : cameras.length ? <div className="grid gap-4 lg:grid-cols-2">{cameras.map((c) => <CameraCard key={c.id} camera={c} />)}</div>
          : <Card><EmptyState icon={Video} title="No cameras configured" text="Add a camera to start monitoring." action={<Link href="/cameras" className="text-sm text-accent hover:underline">Go to cameras</Link>} /></Card>}
      </section>
      <section aria-labelledby="recent">
        <div className="mb-3 flex items-center justify-between"><h2 id="recent" className="text-lg font-semibold">Recent activity</h2><Link href="/activity" className="text-sm text-accent hover:underline">View all</Link></div>
        <Card>{!acts ? <Skeleton className="m-4 h-24" /> : acts.length ? <ActivityList items={acts} /> : <EmptyState title="No activity yet" text="Real events — sign-ins, agent connections, configuration changes — appear here." />}</Card>
      </section>
    </div>
  );
}
