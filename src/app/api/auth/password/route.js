import bcrypt from 'bcryptjs';
import { route, json, fail, readJson } from '@/lib/utils/api';

// Passwords live in an environment variable (no writable store on Vercel), so this verifies the current
// password and generates a new bcrypt hash for the owner to put into AUTH_PASSWORD_HASH.
export const POST = route(async (req) => {
  const b = await readJson(req);
  if (typeof b.current !== 'string' || !(await bcrypt.compare(b.current, process.env.AUTH_PASSWORD_HASH || ''))) return fail('Current password is incorrect', 422, { fields: { current: 'Current password is incorrect' } });
  if (typeof b.next !== 'string' || b.next.length < 10 || b.next.length > 100) return fail('New password must be 10–100 characters', 422, { fields: { next: 'Use 10–100 characters' } });
  return json({ hash: await bcrypt.hash(b.next, 12) });
});
