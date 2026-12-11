'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Maximize2, Minimize2, RefreshCw, Loader2, VideoOff } from 'lucide-react';
import { useApp } from '@/components/layout/AppProvider';
import { api } from '@/lib/utils/fetcher';
import { Button } from '@/components/ui';

function buildSrc(url, quality, n) {
  try { const u = new URL(url); if (quality !== 'auto') u.searchParams.set('quality', quality); if (n) u.searchParams.set('_r', String(n)); return u.toString(); } catch { return null; }
}
const PLACEHOLDER = {
  disabled: ['Camera disabled', 'Enable this camera to monitor it.'],
  demo: ['Demo mode', 'Sample state only — there is no real video feed.'],
  connecting: ['Connecting to camera…', 'Waiting for the local agent to report this camera.'],
  online: ['Camera stream unavailable', 'The camera is online, but no browser-compatible stream is configured.'],
  offline: ['Camera stream unavailable', 'The camera is offline or the local agent is not connected.'],
};

/** Reusable player: MJPEG via <img>, MP4/WebM/native-HLS via <video>. RTSP is never played directly. */
export default function VideoPlayer({ camera, className = '' }) {
  const { settings, refresh } = useApp();
  const live = camera.live, { auto, intervalSec, maxAttempts } = settings.reconnect;
  const [phase, setPhase] = useState('loading'), [nonce, setNonce] = useState(0), [tries, setTries] = useState(0), [full, setFull] = useState(false);
  const wrap = useRef(null), media = useRef(null), reported = useRef(false);
  const src = live.streamUrl ? buildSrc(live.streamUrl, settings.streamQuality, nonce) : null;

  useEffect(() => { setPhase('loading'); setTries(0); reported.current = false; }, [live.streamUrl, live.streamType]);
  useEffect(() => { // release the MJPEG connection on unmount
    const m = media; return () => { if (m.current?.tagName === 'IMG') m.current.src = ''; };
  }, []);
  useEffect(() => {
    const f = () => setFull(document.fullscreenElement === wrap.current);
    document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  useEffect(() => {
    if (phase !== 'error') return;
    if (auto && tries < maxAttempts) {
      const t = setTimeout(() => { setTries((n) => n + 1); setNonce((n) => n + 1); setPhase('loading'); }, intervalSec * 1000);
      return () => clearTimeout(t);
    }
    if (!reported.current) { reported.current = true; api('/api/activity', { method: 'POST', body: { event_type: 'stream_error', camera_id: camera.id } }).catch(() => {}); }
  }, [phase, auto, tries, maxAttempts, intervalSec, camera.id]);

  const ready = useCallback(() => { setPhase('playing'); setTries(0); }, []);
  const failed = useCallback(() => setPhase('error'), []);
  const retry = () => { setTries(0); setNonce((n) => n + 1); setPhase('loading'); reported.current = false; refresh(); };
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen?.());

  const [t0, t1] = PLACEHOLDER[live.demo ? 'demo' : live.state] || PLACEHOLDER.offline;
  const title = live.state === 'online' && !live.demo ? 'Camera online — no video stream yet' : t0;
  const text = live.message || t1;
  const Overlay = ({ children, icon: I = Camera, spin }) => (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bg2/95 p-4 text-center"><I className={`h-8 w-8 ${spin ? 'animate-spin text-accent' : 'text-mute'}`} />{children}</div>
  );

  return (
    <div ref={wrap} className={`group relative aspect-video overflow-hidden rounded-xl border border-line bg-black ${className}`}>
      {src && live.streamType === 'mjpeg' && <img key={nonce} ref={media} src={src} alt={`${camera.name} live stream`} onLoad={ready} onError={failed} className="h-full w-full object-contain" />}
      {src && live.streamType === 'video' && <video key={nonce} ref={media} src={src} autoPlay muted playsInline onPlaying={ready} onError={failed} className="h-full w-full object-contain" />}
      {src && phase === 'loading' && <Overlay icon={Loader2} spin><p className="text-sm text-ink2">{tries ? `Reconnecting… (${tries}/${maxAttempts})` : 'Connecting to stream…'}</p></Overlay>}
      {src && phase === 'error' && (
        <Overlay icon={VideoOff}><p className="text-sm font-medium">Stream disconnected</p><p className="text-xs text-ink2">{auto && tries < maxAttempts ? `Retrying in ${intervalSec}s…` : 'Could not load the stream.'}</p><Button size="sm" onClick={retry}><RefreshCw className="h-3.5 w-3.5" />Retry</Button></Overlay>
      )}
      {!src && (
        <Overlay icon={live.state === 'connecting' && !live.demo ? Loader2 : Camera} spin={live.state === 'connecting' && !live.demo}>
          <p className="text-sm font-medium">{title}</p><p className="max-w-xs text-xs text-ink2">{text}</p>
          {live.state !== 'disabled' && <Button size="sm" onClick={retry} className="mt-1"><RefreshCw className="h-3.5 w-3.5" />Retry</Button>}
        </Overlay>
      )}
      {src && phase === 'playing' && <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-ok"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" />LIVE</span>}
      <button onClick={toggleFull} aria-label={full ? 'Exit fullscreen' : 'Fullscreen'} className="absolute bottom-3 right-3 rounded-lg bg-black/60 p-2 text-ink opacity-90 transition hover:bg-black/80 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100">{full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
    </div>
  );
}
