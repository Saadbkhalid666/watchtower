'use client';
import { useCallback, useEffect, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, Activity as ActIcon } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import ActivityList, { EVENTS } from '@/components/dashboard/ActivityList';
import useDebounce from '@/hooks/useDebounce';
import { api } from '@/lib/utils/fetcher';
import { Card, Button, PageHeader, EmptyState, ErrorState, Skeleton, inputCls, cx } from '@/components/ui';

export default function ActivityPage() {
  const { cameras } = useApp();
  const [f, setF] = useState({ q: '', camera: '', type: '', from: '', to: '' }), [page, setPage] = useState(1);
  const [res, setRes] = useState(null), [err, setErr] = useState(null);
  const q = useDebounce(f.q);
  const load = useCallback(async () => {
    const p = new URLSearchParams({ page, pageSize: 15 });
    if (q) p.set('q', q); if (f.camera) p.set('camera', f.camera); if (f.type) p.set('type', f.type);
    if (f.from) p.set('from', new Date(f.from + 'T00:00:00').toISOString());
    if (f.to) p.set('to', new Date(f.to + 'T23:59:59.999').toISOString());
    try { setRes(await api(`/api/activity?${p}`)); setErr(null); } catch (e) { setErr(e.message); }
  }, [page, q, f.camera, f.type, f.from, f.to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => setPage(1), [q, f.camera, f.type, f.from, f.to]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pages = res ? Math.max(1, Math.ceil(res.total / res.pageSize)) : 1;
  const filtered = f.q || f.camera || f.type || f.from || f.to;

  return (
    <>
      <PageHeader title="Activity" text="Real events recorded by WATCHTOWER." />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mute" /><input aria-label="Search activity" placeholder="Search activity…" className={cx(inputCls, 'pl-9')} value={f.q} onChange={set('q')} /></div>
        <select aria-label="Filter by camera" className={inputCls} value={f.camera} onChange={set('camera')}><option value="">All cameras</option>{cameras?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Filter by event type" className={inputCls} value={f.type} onChange={set('type')}><option value="">All events</option>{Object.entries(EVENTS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
        <div className="flex gap-2"><input type="date" aria-label="From date" className={inputCls} value={f.from} onChange={set('from')} /><input type="date" aria-label="To date" className={inputCls} value={f.to} onChange={set('to')} /></div>
      </Card>
      {err ? <ErrorState message={err} onRetry={load} /> : !res ? <Skeleton className="h-72" /> : (
        <Card>
          {res.items.length ? <ActivityList items={res.items} /> : <EmptyState icon={ActIcon} title={filtered ? 'No matching events' : 'No activity yet'} text={filtered ? 'Try changing or clearing the filters.' : 'Events appear here as they happen.'} action={filtered && <Button onClick={() => setF({ q: '', camera: '', type: '', from: '', to: '' })}>Clear filters</Button>} />}
          {res.total > res.pageSize && (
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-ink2">
              <span>{res.total} events · page {page} of {pages}</span>
              <div className="flex gap-2"><Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button><Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button></div>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
