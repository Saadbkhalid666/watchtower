import { route, json, fail } from '@/lib/utils/api';
import { deleteRecording } from '@/lib/database/db';

// Removes the metadata record. Deleting the file itself is the responsibility of the storage owner (agent / storage service).
export const DELETE = route(async (_req, { params }) => {
  const { id } = await params;
  return (await deleteRecording(id)) ? json({ ok: true }) : fail('Recording not found', 404);
});
