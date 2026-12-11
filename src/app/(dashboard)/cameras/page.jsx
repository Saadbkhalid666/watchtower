'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Plus, Pencil, Trash2, FlaskConical, ExternalLink, Video } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import CameraModal from '@/components/cameras/CameraModal';
import { api } from '@/lib/utils/fetcher';
import { Card, Button, StatusBadge, Toggle, PageHeader, EmptyState, ErrorState, Skeleton, ConfirmModal } from '@/components/ui';

const Row = ({ k, v }) => <div><dt className="text-xs text-mute">{k}</dt><dd className="mt-0.5 text-sm">{v}</dd></div>;

export default function CamerasPage() {
  const { cameras, error, refresh, fmt, toast } = useApp();
  const [modal, setModal] = useState(null), [del, setDel] = useState(null), [busy, setBusy] = useState(''), [tests, setTests] = useState({});
  if (error && !cameras) return <ErrorState message={error} onRetry={refresh} />;

  const toggle = async (c, enabled) => { try { await api(`/api/cameras/${c.id}`, { method: 'PATCH', body: { enabled } }); await refresh(); } catch (e) { toast(e.message, 'err'); } };
  const test = async (c) => {
    setBusy(c.id);
    let r; try { r = await api(`/api/cameras/${c.id}/test`, { method: 'POST' }); } catch (e) { r = { ok: false, message: e.message }; }
    setTests((t) => ({ ...t, [c.id]: r }));
    setBusy('');
  };
  const remove = async () => { setBusy('del'); try { await api(`/api/cameras/${del.id}`, { method: 'DELETE' }); await refresh(); setDel(null); } catch (e) { toast(e.message, 'err'); } setBusy(''); };

  return (
    <>
      <PageHeader title="Cameras" text="Manage the cameras WATCHTOWER monitors." actions={<Button variant="primary" onClick={() => setModal({ camera: null })}><Plus className="h-4 w-4" />Add camera</Button>} />
      {!cameras ? <div className="space-y-4"><Skeleton className="h-52" /><Skeleton className="h-52" /></div> : !cameras.length ? <Card><EmptyState icon={Video} title="No cameras yet" text="Add your first camera." /></Card> : (
        <div className="space-y-4">
          {cameras.map((c) => (
            <Card key={c.id} className="animate-up p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="text-lg font-semibold">{c.name}</h3><p className="text-sm text-ink2">{c.description || `Model ${c.model}`}</p></div>
                <div className="flex items-center gap-3"><StatusBadge live={c.live} /><Toggle checked={c.enabled} onChange={(v) => toggle(c, v)} label={`Enable ${c.name}`} /></div>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <Row k="Model" v={c.model} /><Row k="Local IP" v={c.local_ip} />
                <Row k="Protocol" v={c.stream_type === 'none' ? 'Agent-provided' : c.stream_type.toUpperCase()} />
                <Row k="Last seen" v={c.last_seen ? fmt.rel(c.last_seen) : 'Never'} />
                <Row k="Stream" v={c.live.streamAvailable ? 'Available' : 'Unavailable'} /><Row k="ID" v={<code className="text-xs text-ink2">{c.id}</code>} />
              </dl>
              {tests[c.id] && <p role="status" className={`mt-4 rounded-xl border px-3.5 py-2.5 text-sm ${tests[c.id].ok ? 'border-ok/30 bg-ok/10 text-ok' : 'border-warn/30 bg-warn/10 text-warn'}`}>{tests[c.id].message}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href={`/cameras/${c.id}`}><Button size="sm"><ExternalLink className="h-3.5 w-3.5" />Open</Button></Link>
                <Button size="sm" onClick={() => setModal({ camera: c })}><Pencil className="h-3.5 w-3.5" />Edit</Button>
                <Button size="sm" loading={busy === c.id} onClick={() => test(c)}><FlaskConical className="h-3.5 w-3.5" />Test connection</Button>
                <Button size="sm" variant="danger" onClick={() => setDel(c)}><Trash2 className="h-3.5 w-3.5" />Delete</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <CameraModal open={!!modal} camera={modal?.camera} onClose={() => setModal(null)} onSaved={refresh} />
      <ConfirmModal open={!!del} title="Delete camera?" text={`"${del?.name}" will be removed from WATCHTOWER. Its past activity stays in the log. This cannot be undone.`} loading={busy === 'del'} onConfirm={remove} onClose={() => setDel(null)} />
    </>
  );
}
