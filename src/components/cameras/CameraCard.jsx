'use client';
import Link from 'next/link';
import { ExternalLink, SignalHigh, SignalMedium, SignalLow, Clock } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import VideoPlayer from './VideoPlayer';
import { Card, StatusBadge, Button } from '@/components/ui';

const QUAL = { good: [SignalHigh, 'Good', 'text-ok'], fair: [SignalMedium, 'Fair', 'text-warn'], poor: [SignalLow, 'Poor', 'text-err'] };

export default function CameraCard({ camera }) {
  const { fmt, agent } = useApp(), raw = QUAL[camera.live.quality], q = raw && { Icon: raw[0], label: raw[1], tone: raw[2] };
  return (
    <Card className="animate-up p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="truncate font-semibold">{camera.name}</h3><p className="text-xs text-ink2">Model {camera.model} · {camera.local_ip}</p></div>
        <StatusBadge live={camera.live} />
      </div>
      <VideoPlayer camera={camera} />
      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]" aria-label="Connection chain">
        {[['Agent', agent?.status === 'online' || agent?.status === 'demo'], ['Camera', camera.live.state === 'online'], ['Stream', camera.live.streamAvailable]].map(([k, ok]) => <span key={k} className={`rounded-full border px-2 py-0.5 ${ok ? 'border-ok/30 bg-ok/10 text-ok' : 'border-line text-ink2'}`}>{k}: {ok ? 'OK' : 'not available'}</span>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 text-xs text-ink2">
          <p className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Last connected: {camera.live.lastSeen ? fmt.dateTime(camera.live.lastSeen) : 'never'}</p>
          <p className="flex items-center gap-1.5">{q ? <><q.Icon className={`h-3.5 w-3.5 ${q.tone}`} />Connection quality: {q.label}</> : <span className="text-mute">Connection quality: no telemetry</span>}</p>
        </div>
        <Link href={`/cameras/${camera.id}`}><Button size="sm"><ExternalLink className="h-3.5 w-3.5" />Open details</Button></Link>
      </div>
    </Card>
  );
}
