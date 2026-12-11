/**
 * Server-side agent service layer. The frontend never talks to cameras or vendor protocols directly.
 *
 * AGENT API CONTRACT (agent -> WATCHTOWER, always outbound HTTPS, header "Authorization: Bearer <AGENT_TOKEN>"):
 *  POST /api/agent/register   { agentId, name, version?, cameras?: [CameraState] }  -> { ok, serverTime }
 *  POST /api/agent/heartbeat  { agentId, name?, version?, cameras: [CameraState] }  -> { ok, serverTime, cameras:[{id,enabled,stream_type}] }
 *     Send every 10–15 s. No heartbeat for AGENT_STALE_MS (45 s default) => agent + cameras shown offline.
 *  CameraState = { id, status: 'online'|'offline'|'connecting', streamUrl?: https URL, streamType?: 'mjpeg'|'video', quality?: 'good'|'fair'|'poor' }
 *     id matches a camera id configured in WATCHTOWER (e.g. "v720"). streamUrl must be browser-playable (MJPEG or
 *     MP4/WebM/native HLS) and protected by the agent/relay (e.g. short-lived signed URL). RTSP is NOT browser-playable.
 *     The player appends ?quality=low|high when the user picks a quality preference (ignore if unsupported).
 *  Optional agent health probe (user-configured endpoint): GET {agentEndpoint}/health -> 200.
 * Camera control (enable/disable) is communicated back in the heartbeat response.
 */
import * as db from '@/lib/database/db';
import { agentConfig } from './agent-config';
import { buildSnapshot, isFresh } from './agent-status';
import { checkStreamUrl } from '@/lib/validation/schemas';
import { HttpError } from '@/lib/utils/errors';

export async function getSnapshot() {
  const [cameras, agent] = await Promise.all([db.listCameras(), db.getAgent()]);
  // Serverless has no background jobs, so agent-offline transitions are recorded lazily when status is read.
  if (!agentConfig().demo && agent?.status === 'online' && !isFresh(agent)) {
    agent.status = 'offline';
    await db.upsertAgent(agent);
    await db.addActivity({ event_type: 'agent_disconnected', description: `Agent "${agent.name}" stopped sending heartbeats` });
  }
  return { cameras, agent, snapshot: buildSnapshot(cameras, agent) };
}


const STATES = ['online', 'offline', 'connecting'];

function sanitize(s) {
  const url =
    typeof s.streamUrl === 'string' && !checkStreamUrl(s.streamUrl)
      ? s.streamUrl
      : null;

  const reason =
    typeof s.reason === 'string' && s.reason.trim()
      ? s.reason.trim().slice(0, 200)
      : null;

  const supportedTypes = ['mjpeg', 'video', 'fmp4'];

  return {
    id: String(s.id),
    status: STATES.includes(s.status) ? s.status : 'offline',
    streamUrl: url,
    streamType:
      url && supportedTypes.includes(s.streamType)
        ? s.streamType
        : 'none',
    quality: ['good', 'fair', 'poor'].includes(s.quality)
      ? s.quality
      : null,
    ...(reason ? { reason } : {}),
  };
}


export async function applyHeartbeat(body, { register = false } = {}) {
  if (typeof body.agentId !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(body.agentId)) throw new HttpError(422, 'agentId must be 3–64 chars (letters, digits, - _)');
  if (body.cameras !== undefined && !Array.isArray(body.cameras)) throw new HttpError(422, 'cameras must be an array');
  const [prev, cams] = await Promise.all([db.getAgent(), db.listCameras()]);
  const known = new Set(cams.map((c) => c.id));
  const wasOnline = !register && prev?.id === body.agentId && prev.status === 'online' && isFresh(prev);
  const prevStates = wasOnline ? prev.camera_states || [] : [];
  const byId = new Map();
  for (const s of body.cameras || []) {
    if (s && known.has(s.id)) byId.set(s.id, sanitize(s));
  }
  const states = [...byId.values()];
  const rawName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : prev?.name || 'Home Agent';
  const name = String(rawName).slice(0, 40);
  const rawVersion = typeof body.version === 'string' && body.version.trim() ? body.version.trim() : prev?.version || '';
  const version = String(rawVersion).slice(0, 20) || null;
  await db.upsertAgent({ id: body.agentId, name, status: 'online', last_heartbeat: new Date().toISOString(), version, camera_states: states });
  if (!wasOnline) await db.addActivity({ event_type: 'agent_connected', description: `Agent "${name}" ${register ? 'registered' : 'connected'}` });
  for (const s of states) {
    const p = prevStates.find((x) => x.id === s.id), cam = cams.find((c) => c.id === s.id);
    if ((p?.status || 'offline') !== s.status && s.status !== 'connecting') await db.addActivity({ event_type: s.status === 'online' ? 'camera_online' : 'camera_offline', camera_id: s.id, description: `${cam.name} is ${s.status}` });
    if (s.status === 'online') {
      if (s.streamUrl && !p?.streamUrl) await db.addActivity({ event_type: 'stream_available', camera_id: s.id, description: `Stream became available for ${cam.name}` });
      try { await db.updateCamera(s.id, { last_seen: new Date().toISOString() }); } catch (e) { console.error('[heartbeat] last_seen update failed:', e.message); }
    }
  }
  return { ok: true, serverTime: new Date().toISOString(), cameras: cams.map((c) => ({ id: c.id, enabled: c.enabled, stream_type: c.stream_type })) };
}

// Basic SSRF guard for server-side probes (owner-configured URLs only).
export function probeTargetError(raw) {
  let u; try { u = new URL(raw); } catch { return 'Invalid URL'; }
  if (!['https:', 'http:'].includes(u.protocol)) return 'Only http(s) URLs can be tested';
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '::1' || /^\[?(fc|fd|fe80)/.test(h) || /^(10|127|0)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) return 'The server cannot reach private/local addresses — the agent must expose a public HTTPS endpoint or relay';
  return null;
}

export async function probeUrl(url) {
  const err = probeTargetError(url);
  if (err) return { ok: false, message: err };
  const ctrl = new AbortController(), t0 = Date.now(), timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store', redirect: 'manual' });
    const ms = Date.now() - t0;
    ctrl.abort(); // don't read an endless MJPEG body
    return r.status < 400 ? { ok: true, latencyMs: ms, message: `Reachable (HTTP ${r.status}, ${ms} ms)` } : { ok: false, message: `Endpoint responded with HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, message: e.name === 'AbortError' ? 'Timed out after 4 s' : 'Endpoint unreachable' };
  } finally { clearTimeout(timer); }
}
