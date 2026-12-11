import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { getSession } from '@/lib/auth/session';
import { HttpError } from './errors';
import { addActivity } from '@/lib/database/db';

const lastAuthFail = (globalThis.__wtAf ??= { t: 0 });

export { HttpError };
export const json = (d, s = 200) => NextResponse.json(d, { status: s, headers: { 'Cache-Control': 'no-store' } });
export const fail = (m, s = 400, extra = {}) => json({ error: m, ...extra }, s);
export const clientIp = (req) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';

export async function readJson(req) {
  try { const b = await req.json(); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch {}
  throw new HttpError(400, 'Request body must be a JSON object');
}

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();
export function agentAuthOk(req) {
  const t = (process.env.AGENT_TOKEN || '').trim();
  if (!t) return false;
  const h = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  const token = m ? m[1].trim() : '';
  return crypto.timingSafeEqual(sha(token), sha(t));
}

// CSRF defence: SameSite=Strict cookies + Origin check on state-changing browser requests.
function sameOrigin(req) {
  const o = req.headers.get('origin');
  if (o) { try { return new URL(o).host === req.headers.get('host'); } catch { return false; } }
  return req.headers.get('sec-fetch-site') !== 'cross-site';
}

/** Wraps a route handler: auth, CSRF, error handling. opts.agent = bearer-token auth for the local agent. */
export function route(handler, { auth = true, agent = false } = {}) {
  return async (req, ctx) => {
    try {
      if (agent) {
        if (!process.env.AGENT_TOKEN) return fail('Agent integration is not configured (AGENT_TOKEN missing)', 503);
        if (!agentAuthOk(req)) {
          if (Date.now() - lastAuthFail.t > 300000) { lastAuthFail.t = Date.now(); await addActivity({ event_type: 'agent_auth_failed', description: 'An agent request was rejected: AGENT_TOKEN does not match' }); }
          return fail('Unauthorized: agent token mismatch', 401);
        }
      } else {
        if (!['GET', 'HEAD'].includes(req.method) && !sameOrigin(req)) return fail('Cross-origin request blocked', 403);
        if (auth) {
          const s = await getSession();
          if (!s) return fail('Unauthorized', 401);
          req.session = s;
        }
      }
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return fail(e.message, e.status, e.extra);
      if (agent) return fail(`Server error while handling agent request: ${e?.message || 'unknown'}${e?.code ? ` (code ${e.code})` : ''}`, 500); // token-authenticated caller: expose cause so DB problems are diagnosable
      console.error('[api]', req.method, req.nextUrl?.pathname, e?.message);
      return fail('Internal server error', 500);
    }
  };
}
