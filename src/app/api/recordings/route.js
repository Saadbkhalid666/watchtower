import { route, json } from '@/lib/utils/api';
import * as db from '@/lib/database/db';

export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const r = await db.listRecordings({ q: (p.get('q') || '').slice(0, 100), camera: p.get('camera') || undefined, page: p.get('page'), pageSize: p.get('pageSize') });
  return json({ ...r, configured: process.env.RECORDINGS_INTEGRATION === 'true' || r.total > 0 });
});
