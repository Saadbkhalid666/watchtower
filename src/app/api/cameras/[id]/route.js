import { route, json, fail, readJson } from '@/lib/utils/api';
import { validateCamera } from '@/lib/validation/schemas';
import * as db from '@/lib/database/db';
import { getSnapshot } from '@/lib/agent/agent-client';
import { mergeCameras } from '@/lib/agent/agent-status';

export const GET = route(async (_req, { params }) => {
  const { id } = await params;
  const { cameras, snapshot } = await getSnapshot();
  const cam = mergeCameras(cameras, snapshot).find((c) => c.id === id);
  return cam ? json({ camera: cam }) : fail('Camera not found', 404);
});

export const PATCH = route(async (req, { params }) => {
  const { id } = await params;
  const { errors, values } = validateCamera(await readJson(req), { partial: true });
  if (errors) return fail('Validation failed', 422, { fields: errors });
  if (!Object.keys(values).length) return fail('No changes supplied', 400);
  const cam = await db.updateCamera(id, values);
  if (!cam) return fail('Camera not found', 404);
  await db.addActivity({ event_type: 'camera_updated', camera_id: id, description: `Camera configuration updated: ${Object.keys(values).join(', ')}` });
  return json({ camera: cam });
});

export const DELETE = route(async (_req, { params }) => {
  const { id } = await params;
  const cam = await db.getCamera(id);
  if (!cam || !(await db.deleteCamera(id))) return fail('Camera not found', 404);
  await db.addActivity({ event_type: 'camera_deleted', description: `Camera "${cam.name}" deleted` });
  return json({ ok: true });
});
