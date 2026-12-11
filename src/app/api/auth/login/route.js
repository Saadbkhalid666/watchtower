import bcrypt from 'bcryptjs';
import { route, json, fail, readJson, clientIp } from '@/lib/utils/api';
import { authConfigured, signToken, COOKIE } from '@/lib/auth/token';
import { cookieOptions } from '@/lib/auth/session';
import { validateLogin } from '@/lib/validation/schemas';
import { checkRate, recordFailure, resetRate } from '@/lib/utils/rate-limit';
import { addActivity, touchUser } from '@/lib/database/db';

export const POST = route(async (req) => {
  if (!authConfigured()) return fail('Authentication is not configured. Set AUTH_EMAIL, AUTH_PASSWORD_HASH and SESSION_SECRET (32+ chars) — see README.', 503, { code: 'AUTH_NOT_CONFIGURED' });
  const ip = clientIp(req), rl = checkRate(ip);
  if (!rl.ok) return fail('Too many failed attempts. Try again later.', 429, { retryAfter: rl.retryAfter });
  const { errors, values } = validateLogin(await readJson(req));
  if (errors) return fail('Validation failed', 422, { fields: errors });
  const emailOk = values.email.toLowerCase() === process.env.AUTH_EMAIL.trim().toLowerCase();
  const pwOk = await bcrypt.compare(values.password, process.env.AUTH_PASSWORD_HASH); // always compared: constant-ish timing
  if (!(emailOk && pwOk)) {
    recordFailure(ip);
    await addActivity({ event_type: 'login_failed', description: 'Failed sign-in attempt' });
    return fail('Invalid email or password', 401);
  }
  resetRate(ip);
  const { jwt, ttl } = await signToken(process.env.AUTH_EMAIL.trim(), values.remember);
  const res = json({ ok: true });
  res.cookies.set(COOKIE, jwt, cookieOptions(values.remember ? ttl : undefined));
  await addActivity({ event_type: 'login', description: 'User logged in' });
  await touchUser(process.env.AUTH_EMAIL.trim());
  return res;
}, { auth: false });
