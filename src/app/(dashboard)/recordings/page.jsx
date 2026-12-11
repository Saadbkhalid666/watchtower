'use client';
import { useCallback, useEffect, useState } from 'react';
import { Search, Film, Play, Trash2, HardDrive } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import useDebounce from '@/hooks/useDebounce';
import { api } from '@/lib/utils/fetcher';
import { Card, Button, PageHeader, EmptyState, ErrorState, Skeleton, Modal, ConfirmModal, inputCls, cx } from '@/components/ui';

const size = (b) => (b == null ? '—' : b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${(b / 1e6).toFixed(1)} MB`);
const dur = (s) => (s == null ? '—' : `${Math.floor(s / 3600) ? Math.floor(s / 3600) + 'h ' : ''}${Math.floor((s % 3600) / 60)}m ${s % 60}s`);
const playable = (u) => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } };

export default function Recordings() {
  const { cameras, fmt, toast } = useApp();
  const [f, setF] = useState({ q: '', camera: '' }), [res, setRes] = useState(null), [err, setErr] = useState(null), [play, setPlay] = useState(null), [del, setDel] = useState(null), [busy, setBusy] = useState(false);
  const q = useDebounce(f.q);
  const load = useCallback(async () => {
    const p = new URLSearchParams(); if (q) p.set('q', q); if (f.camera) p.set('camera', f.camera);
    try { setRes(await api(`/api/recordings?${p}`)); setErr(null); } catch (e) { setErr(e.message); }
  }, [q, f.camera]);
  useEffect(() => { load(); }, [load]);
  const remove = async () => { setBusy(true); try { await api(`/api/recordings/${del.id}`, { method: 'DELETE' }); setDel(null); await load(); } catch (e) { toast(e.message, 'err'); } setBusy(false); };

  return (
    <>
      <PageHeader title="Recordings" text="Recording metadata from your local storage integration." />
      {err ? <ErrorState message={err} onRetry={load} /> : !res ? <Skeleton className="h-64" /> : (
        <>
          {!res.configured && <Card className="mb-4 flex items-start gap-3 border-warn/30 p-4"><HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-warn" /><div><p className="font-medium text-warn">Local recording integration is not configured yet.</p><p className="mt-1 text-sm text-ink2">Recordings are stored by the local agent or a dedicated storage service — never on Vercel. This page lists their metadata once that integration reports it.</p></div></Card>}
          <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_220px]">
            <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mute" /><input aria-label="Search recordings" placeholder="Search file name…" className={cx(inputCls, 'pl-9')} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
            <select aria-label="Filter by camera" className={inputCls} value={f.camera} onChange={(e) => setF({ ...f, camera: e.target.value })}><option value="">All cameras</option>{cameras?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </Card>
          <Card className="overflow-hidden">
            {!res.items.length ? <EmptyState icon={Film} title={f.q || f.camera ? 'No matching recordings' : 'No recordings'} text={res.configured ? 'Nothing matches the current filters.' : 'No recordings exist yet.'} /> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-line text-xs text-mute"><tr>{['File', 'Camera', 'Date', 'Duration', 'Size', ''].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">{res.items.map((r) => (
                  <tr key={r.id}><td className="px-4 py-3">{r.file_name}</td><td className="px-4 py-3 text-ink2">{r.camera_name || '—'}</td><td className="px-4 py-3 text-ink2">{fmt.dateTime(r.created_at)}</td><td className="px-4 py-3 text-ink2">{dur(r.duration)}</td><td className="px-4 py-3 text-ink2">{size(r.file_size)}</td>
                    <td className="px-4 py-3"><div className="flex justify-end gap-2"><Button size="sm" disabled={!playable(r.storage_reference)} title={playable(r.storage_reference) ? '' : 'No playback URL available'} onClick={() => setPlay(r)}><Play className="h-3.5 w-3.5" />Play</Button><Button size="sm" variant="danger" onClick={() => setDel(r)} aria-label={`Delete ${r.file_name}`}><Trash2 className="h-3.5 w-3.5" /></Button></div></td></tr>
                ))}</tbody></table></div>
            )}
          </Card>
        </>
      )}
      <Modal open={!!play} onClose={() => setPlay(null)} title={play?.file_name || ''} wide>{play && <video src={play.storage_reference} controls autoPlay className="w-full rounded-xl bg-black" />}</Modal>
      <ConfirmModal open={!!del} title="Delete recording record?" text="This removes the recording's metadata from WATCHTOWER. The video file itself is managed by your storage integration." loading={busy} onConfirm={remove} onClose={() => setDel(null)} />
    </>
  );
}
