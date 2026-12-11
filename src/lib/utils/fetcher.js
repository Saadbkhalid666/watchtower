export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/api/auth/login')) {
    window.location.href = '/login';
    throw new Error('Session expired');
  }
  if (!res.ok) {
    const e = new Error(data?.error || `Request failed (${res.status})`);
    e.fields = data?.fields; e.status = res.status; e.data = data;
    throw e;
  }
  return data;
}
