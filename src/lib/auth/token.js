import { SignJWT, jwtVerify } from 'jose';
export const COOKIE = 'wt_session';
const secret = () => { const s = process.env.SESSION_SECRET; return s && s.length >= 32 ? new TextEncoder().encode(s) : null; };
export const authConfigured = () => Boolean(process.env.AUTH_EMAIL && /^\$2[aby]\$\d\d\$.{53}$/.test(process.env.AUTH_PASSWORD_HASH || '') && secret());
export async function signToken(email, remember) {
  const k = secret(); if (!k) throw new Error('SESSION_SECRET missing');
  const ttl = remember ? 60 * 60 * 24 * 30 : 60 * 60 * 12;
  const jwt = await new SignJWT({ email }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${ttl}s`).sign(k);
  return { jwt, ttl };
}
export async function verifyToken(t) {
  const k = secret(); if (!k || !t) return null;
  try { return (await jwtVerify(t, k, { algorithms: ['HS256'] })).payload; } catch { return null; }
}
