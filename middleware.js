import { NextResponse } from 'next/server';
import { COOKIE, verifyToken } from '@/lib/auth/token';

// Agent endpoints authenticate with a bearer token inside the route; login is public.
const PUBLIC_API = ['/api/auth/login', '/api/auth/logout', '/api/agent/heartbeat', '/api/agent/register'];

export async function middleware(req) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_API.includes(pathname)) return NextResponse.next();
  const s = await verifyToken(req.cookies.get(COOKIE)?.value);
  if (pathname === '/login') return s ? NextResponse.redirect(new URL('/overview', req.url)) : NextResponse.next();
  if (s) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const u = new URL('/login', req.url);
  if (pathname !== '/') u.searchParams.set('next', pathname);
  return NextResponse.redirect(u);
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)'] };
