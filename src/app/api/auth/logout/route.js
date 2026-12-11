import { route, json } from '@/lib/utils/api';
import { COOKIE } from '@/lib/auth/token';
import { cookieOptions, getSession } from '@/lib/auth/session';
import { addActivity } from '@/lib/database/db';

export const POST = route(async () => {
  if (await getSession()) await addActivity({ event_type: 'logout', description: 'User logged out' });
  const res = json({ ok: true });
  res.cookies.set(COOKIE, '', { ...cookieOptions(), maxAge: 0 });
  return res;
}, { auth: false });
