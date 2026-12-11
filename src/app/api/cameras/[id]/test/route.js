import { route, json, fail } from '@/lib/utils/api';
import * as db from '@/lib/database/db';
import { getSnapshot, probeUrl } from '@/lib/agent/agent-client';

export const POST = route(async (_req, { params }) => {
  const { id } = await params;
  const cam = await db.getCamera(id);
  if (!cam) return fail('Camera not found', 404);
  const { snapshot } = await getSnapshot(), l = snapshot.live[id];
  let r;
  if (snapshot.mode === 'demo') r = { ok: false, message: 'Demo mode is active — there is no real camera connection to test.' };
  else if (!cam.enabled) r = { ok: false, message: 'Camera is disabled.' };
  else if (snapshot.agent.status !== 'online') r = { ok: false, message: 'Local agent is not connected (no recent heartbeat).' };
  else if (l.state !== 'online') r = { ok: false, message: `Agent reports this camera as ${l.state}${l.reason ? ` — ${l.reason}` : '.'}` };
  else if (!l.streamUrl) r = { ok: true, message: `Camera is online, but no browser-compatible stream URL is available yet${l.reason ? ` (${l.reason})` : '.'}` };
  else r = await probeUrl(l.streamUrl);
  await db.addActivity({ event_type: 'test_connection', camera_id: id, description: `Connection test for ${cam.name}: ${r.ok ? 'passed' : 'failed'} — ${r.message}` });
  return json(r);
});
