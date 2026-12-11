'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/utils/fetcher';
import { Modal, Field, Button, Toggle, inputCls, cx } from '@/components/ui';

const EMPTY = { name: '', model: '', local_ip: '', description: '', stream_type: 'none', stream_endpoint: '', enabled: true };

export default function CameraModal({ open, camera, onClose, onSaved }) {
  const [f, setF] = useState(EMPTY), [errs, setErrs] = useState({}), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { if (open) { setF(camera ? { ...EMPTY, ...camera, description: camera.description || '', stream_endpoint: camera.stream_endpoint || '' } : EMPTY); setErrs({}); setErr(''); } }, [open, camera]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(''); setErrs({});
    const body = { name: f.name, model: f.model, local_ip: f.local_ip, description: f.description, stream_type: f.stream_type, stream_endpoint: f.stream_endpoint, enabled: f.enabled };
    try {
      await api(camera ? `/api/cameras/${camera.id}` : '/api/cameras', { method: camera ? 'PATCH' : 'POST', body });
      await onSaved(); onClose();
    } catch (x) { setErr(x.fields ? '' : x.message); setErrs(x.fields || {}); } finally { setBusy(false); }
  }
  const inp = (k, extra = {}) => (id, bad) => <input id={id} className={cx(inputCls, bad && 'border-err/60')} value={f[k]} onChange={set(k)} {...extra} />;

  return (
    <Modal open={open} onClose={onClose} title={camera ? `Edit ${camera.name}` : 'Add camera'}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <div role="alert" className="rounded-xl border border-err/30 bg-err/10 px-3.5 py-2.5 text-sm text-err">{err}</div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={errs.name}>{inp('name', { placeholder: 'Home Camera 03', maxLength: 60 })}</Field>
          <Field label="Model" error={errs.model}>{inp('model', { placeholder: 'V720', maxLength: 40 })}</Field>
        </div>
        <Field label="Local IP address" error={errs.local_ip} hint="Initial configuration only — IPs may change on your network.">{inp('local_ip', { placeholder: '192.168.1.3', inputMode: 'decimal' })}</Field>
        <Field label="Description" error={errs.description}>{inp('description', { placeholder: 'Optional', maxLength: 300 })}</Field>
        <div className="grid gap-4 sm:grid-cols-[150px_1fr]">
          <Field label="Stream type" error={errs.stream_type}>{(id) => <select id={id} className={inputCls} value={f.stream_type} onChange={set('stream_type')}><option value="none">None / from agent</option><option value="mjpeg">MJPEG</option><option value="video">Video (MP4/HLS)</option></select>}</Field>
          <Field label="Stream endpoint (optional override)" error={errs.stream_endpoint} hint="Browser-playable http(s) URL. RTSP must be bridged by the agent. No credentials in the URL.">{inp('stream_endpoint', { placeholder: 'https://relay.example.com/v720.mjpg', inputMode: 'url' })}</Field>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-line bg-bg2 px-4 py-3"><span className="text-sm">Camera enabled</span><Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Camera enabled" /></div>
        <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{camera ? 'Save changes' : 'Add camera'}</Button></div>
      </form>
    </Modal>
  );
}
