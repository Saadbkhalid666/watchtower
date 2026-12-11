import { route, json, fail, readJson } from '@/lib/utils/api';
import { validateCamera } from '@/lib/validation/schemas';
import * as db from '@/lib/database/db';
import { getSnapshot } from '@/lib/agent/agent-client';
import { mergeCameras } from '@/lib/agent/agent-status';

export const GET = route(async () => {
  const { cameras, snapshot } = await getSnapshot();
  return json({ cameras: mergeCameras(cameras, snapshot), agent: snapshot.agent, mode: snapshot.mode, db: db.dbMode() });
});

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 26) || 'camera';

export const POST = route(async (req) => {
  const b = await readJson(req);
  const { errors, values } = validateCamera(b);
  if (errors) return fail('Validation failed', 422, { fields: errors });
  const ids = new Set((await db.listCameras()).map((c) => c.id));
  let id = typeof b.id === 'string' && /^[a-z0-9][a-z0-9-]{1,31}$/.test(b.id) ? b.id : slug(values.name);
  for (let n = 2; ids.has(id) && !b.id; n++) id = `${slug(values.name)}-${n}`;
  if (ids.has(id)) return fail('A camera with this ID already exists', 409);
  const cam = await db.createCamera({ id, enabled: true, ...values });
  await db.addActivity({ event_type: 'camera_created', camera_id: cam.id, description: `Camera "${cam.name}" added` });
  return json({ camera: cam }, 201);
});
