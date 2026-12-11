import { route, json, fail, readJson } from '@/lib/utils/api';
import * as db from '@/lib/database/db';

const EVENT_TYPES = ['login', 'logout', 'login_failed', 'camera_created', 'camera_updated', 'camera_deleted', 'settings_updated', 'agent_connected', 'agent_disconnected', 'camera_online', 'camera_offline', 'stream_available', 'stream_error', 'test_connection', 'agent_auth_failed'];
const iso = (v) => { const d = v && new Date(v); return d && !isNaN(d) ? d.toISOString() : undefined; };

export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams, type = p.get('type');
  if (type && !EVENT_TYPES.includes(type)) return fail('Unknown event type', 422);
  return json(await db.listActivities({ q: (p.get('q') || '').slice(0, 100), camera: p.get('camera') || undefined, type: type || undefined, from: iso(p.get('from')), to: iso(p.get('to')), page: p.get('page'), pageSize: p.get('pageSize') }));
});

const last = (globalThis.__wtSe ??= new Map());
// The browser may report a stream error (after exhausting reconnect attempts). Only this event type is accepted.
export const POST = route(async (req) => {
  const b = await readJson(req);
  if (b.event_type !== 'stream_error') return fail('Only stream_error events can be reported', 422);
  const cam = typeof b.camera_id === 'string' ? await db.getCamera(b.camera_id) : null;
  if (!cam) return fail('Camera not found', 404);
  if (Date.now() - (last.get(cam.id) || 0) < 60000) return json({ ok: true, deduped: true });
  last.set(cam.id, Date.now());
  await db.addActivity({ event_type: 'stream_error', camera_id: cam.id, description: `Stream error: ${cam.name} could not be loaded in the browser` });
  return json({ ok: true }, 201);
});
