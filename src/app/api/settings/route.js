import { route, json, fail, readJson } from '@/lib/utils/api';
import { validateSettings } from '@/lib/validation/schemas';
import * as db from '@/lib/database/db';

export const GET = route(async () => json({ settings: await db.getSettings(), db: db.dbMode() }));

export const PATCH = route(async (req) => {
  const { errors, values } = validateSettings(await readJson(req));
  if (errors) return fail('Validation failed', 422, { fields: errors });
  const cur = await db.getSettings();
  const settings = await db.saveSettings({ ...cur, ...values });
  await db.addActivity({ event_type: 'settings_updated', description: `Settings updated: ${Object.keys(values).join(', ')}` });
  return json({ settings });
});
