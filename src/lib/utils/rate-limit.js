// In-memory limiter (per server instance). Adequate for a single-user app; use a shared store for strict guarantees.
const hits = (globalThis.__wtRl ??= new Map());
const WINDOW = 15 * 60 * 1000, MAX = 5;
export function checkRate(key) {
  const e = hits.get(key);
  if (!e || Date.now() - e.t > WINDOW) return { ok: true };
  return e.n >= MAX ? { ok: false, retryAfter: Math.ceil((WINDOW - (Date.now() - e.t)) / 1000) } : { ok: true };
}
export function recordFailure(key) {
  const e = hits.get(key);
  if (!e || Date.now() - e.t > WINDOW) hits.set(key, { n: 1, t: Date.now() }); else e.n++;
}
export const resetRate = (k) => hits.delete(k);
