'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { RefreshCw, Settings, FlaskConical, ArrowLeft, Video } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import VideoPlayer from '@/components/cameras/VideoPlayer';
import CameraModal from '@/components/cameras/CameraModal';
import ActivityList from '@/components/dashboard/ActivityList';
import { api } from '@/lib/utils/fetcher';
import { Card, Button, StatusBadge, EmptyState, Skeleton } from '@/components/ui';

const Row = ({ k, v }) => <div className="flex justify-between gap-4 py-2.5 text-sm"><dt className="text-ink2">{k}</dt><dd className="text-right">{v}</dd></div>;

export default function CameraDetail() {
  const { id } = useParams(), { cameras, refresh, fmt } = useApp(), router = useRouter();
  const camera = cameras?.find((c) => c.id === id);
  const [edit, setEdit] = useState(false), [key, setKey] = useState(0), [test, setTest] = useState(null), [busy, setBusy] = useState(false), [acts, setActs] = useState(null);
  useEffect(() => { api(`/api/activity?camera=${encodeURIComponent(id)}&pageSize=5`).then((r) => setActs(r.items)).catch(() => setActs([])); }, [id]);

  if (!cameras) return <Skeleton className="h-96" />;
  if (!camera) return <Card><EmptyState icon={Video} title="Camera not found" text="It may have been deleted." action={<Link href="/cameras"><Button>Back to cameras</Button></Link>} /></Card>;
  const l = camera.live;
  const reconnect = async () => { setKey((k) => k + 1); await refresh(); };
  const runTest = async () => { setBusy(true); try { setTest(await api(`/api/cameras/${id}/test`, { method: 'POST' })); } catch (e) { setTest({ ok: false, message: e.message }); } setBusy(false); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/cameras" className="inline-flex items-center gap-1.5 text-sm text-ink2 hover:text-ink"><ArrowLeft className="h-4 w-4" />All cameras</Link>
        <div className="flex flex-wrap gap-2"><Button size="sm" onClick={reconnect}><RefreshCw className="h-3.5 w-3.5" />Refresh / reconnect</Button><Button size="sm" loading={busy} onClick={runTest}><FlaskConical className="h-3.5 w-3.5" />Test connection</Button><Button size="sm" onClick={() => setEdit(true)}><Settings className="h-3.5 w-3.5" />Configure</Button></div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="p-4"><VideoPlayer key={key} camera={camera} />{test && <p role="status" className={`mt-3 rounded-xl border px-3.5 py-2.5 text-sm ${test.ok ? 'border-ok/30 bg-ok/10 text-ok' : 'border-warn/30 bg-warn/10 text-warn'}`}>{test.message}</p>}</Card>
        <Card className="p-5">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">{camera.name}</h2><StatusBadge live={l} /></div>
          <dl className="divide-y divide-line">
            <Row k="Model" v={camera.model} /><Row k="Local IP" v={camera.local_ip} /><Row k="Connection" v={l.state} />
            <Row k="Stream" v={l.streamAvailable ? `Available (${l.streamType.toUpperCase()})` : 'Unavailable'} />
            <Row k="Last connected" v={camera.last_seen ? fmt.dateTime(camera.last_seen) : 'Never'} />
            <Row k="Enabled" v={camera.enabled ? 'Yes' : 'No'} />
          </dl>
          {camera.description && <p className="mt-3 border-t border-line pt-3 text-sm text-ink2">{camera.description}</p>}
        </Card>
      </div>
      <h2 className="pt-2 text-lg font-semibold">Recent activity</h2>
      <Card>{!acts ? <Skeleton className="m-4 h-20" /> : acts.length ? <ActivityList items={acts} /> : <EmptyState title="No activity for this camera yet" />}</Card>
      <CameraModal open={edit} camera={camera} onClose={() => setEdit(false)} onSaved={refresh} />
    </div>
  );
}
