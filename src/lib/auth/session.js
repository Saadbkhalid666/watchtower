import { cookies } from 'next/headers';
import { COOKIE, verifyToken } from './token';
export async function getSession() { const c = (await cookies()).get(COOKIE); return c ? verifyToken(c.value) : null; }
export const cookieOptions = (maxAge) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', ...(maxAge ? { maxAge } : {}) });
