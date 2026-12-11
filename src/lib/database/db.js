import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { mergeSettings } from '@/lib/validation/schemas';
import { HttpError } from '@/lib/utils/errors';

// Supabase (service role, server-side only) when configured; otherwise a non-persistent in-memory store for local dev.
const SB = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
export const dbMode = () => (SB() ? 'supabase' : 'memory');
let _c;
const sb = () => (_c ??= createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }));
const now = () => new Date().toISOString();
const seed = (id, name, model, ip) => ({ id, name, model, local_ip: ip, enabled: true, stream_type: 'none', stream_endpoint: null, description: null, last_seen: null, created_at: now(), updated_at: now() });
const mem = (globalThis.__wtMem ??= { cameras: [seed('v720', 'Home Camera 01', 'V720', '192.168.1.3'), seed('v380', 'Home Camera 02', 'V380', '192.168.1.4')], activities: [], recordings: [], settings: {}, agent: null });
const ok = ({ data, error }) => { if (error) throw error; return data; };
const page = (f) => ({ page: Math.max(1, Number(f.page) || 1), size: Math.min(50, Math.max(1, Number(f.pageSize) || 20)) });
const like = (q) => `%${String(q).replace(/[%_,()\\]/g, ' ')}%`;

// ---- cameras
export async function listCameras() { return SB() ? ok(await sb().from('cameras').select('*').order('created_at')) : [...mem.cameras]; }
export async function getCamera(id) { return SB() ? ok(await sb().from('cameras').select('*').eq('id', id).maybeSingle()) : mem.cameras.find((c) => c.id === id) || null; }
export async function createCamera(c) {
  if (SB()) {
    const { data, error } = await sb().from('cameras').insert(c).select().single();
    if (error?.code === '23505') throw new HttpError(409, 'A camera with this ID already exists');
    if (error) throw error;
    return data;
  }
  if (mem.cameras.some((x) => x.id === c.id)) throw new HttpError(409, 'A camera with this ID already exists');
  const row = { ...seed(c.id, c.name, c.model, c.local_ip), ...c };
  mem.cameras.push(row);
  return row;
}
export async function updateCamera(id, p) {
  if (SB()) return ok(await sb().from('cameras').update(p).eq('id', id).select().maybeSingle());
  const c = mem.cameras.find((x) => x.id === id);
  if (!c) return null;
  Object.assign(c, p, { updated_at: now() });
  return c;
}
export async function deleteCamera(id) {
  if (SB()) return ok(await sb().from('cameras').delete().eq('id', id).select('id')).length > 0;
  const i = mem.cameras.findIndex((c) => c.id === id);
  if (i < 0) return false;
  mem.cameras.splice(i, 1);
  return true;
}

// ---- activities
export async function addActivity(a) {
  try {
    const row = { event_type: a.event_type, camera_id: a.camera_id || null, description: String(a.description).slice(0, 300) };
    if (SB()) ok(await sb().from('activities').insert(row));
    else { mem.activities.unshift({ id: randomUUID(), ...row, created_at: now() }); mem.activities.length = Math.min(mem.activities.length, 500); }
  } catch (e) { console.error('[activity]', e.message); }
}
export async function listActivities(f = {}) {
  const { page: p, size } = page(f);
  if (SB()) {
    let q = sb().from('activities').select('*, cameras(name)', { count: 'exact' }).order('created_at', { ascending: false });
    if (f.camera) q = q.eq('camera_id', f.camera);
    if (f.type) q = q.eq('event_type', f.type);
    if (f.q) q = q.ilike('description', like(f.q));
    if (f.from) q = q.gte('created_at', f.from);
    if (f.to) q = q.lte('created_at', f.to);
    const { data, error, count } = await q.range((p - 1) * size, p * size - 1);
    if (error) throw error;
    return { items: data.map(({ cameras, ...a }) => ({ ...a, camera_name: cameras?.name || null })), total: count ?? 0, page: p, pageSize: size };
  }
  let r = mem.activities.map((a) => ({ ...a, camera_name: mem.cameras.find((c) => c.id === a.camera_id)?.name || null }));
  if (f.camera) r = r.filter((a) => a.camera_id === f.camera);
  if (f.type) r = r.filter((a) => a.event_type === f.type);
  if (f.q) r = r.filter((a) => a.description.toLowerCase().includes(String(f.q).toLowerCase()));
  if (f.from) r = r.filter((a) => a.created_at >= f.from);
  if (f.to) r = r.filter((a) => a.created_at <= f.to);
  return { items: r.slice((p - 1) * size, p * size), total: r.length, page: p, pageSize: size };
}

// ---- settings
export async function getSettings() {
  if (SB()) return mergeSettings(ok(await sb().from('settings').select('value').eq('key', 'app').maybeSingle())?.value);
  return mergeSettings(mem.settings);
}
export async function saveSettings(v) {
  if (SB()) ok(await sb().from('settings').upsert({ key: 'app', value: v, updated_at: now() }));
  else mem.settings = v;
  return mergeSettings(v);
}

// ---- agent (single agent; the most recent heartbeat wins)
export async function getAgent() {
  return SB() ? ok(await sb().from('agents').select('*').order('last_heartbeat', { ascending: false, nullsFirst: false }).limit(1).maybeSingle()) : mem.agent;
}
export async function upsertAgent(a) {
  const row = { id: a.id, name: a.name, status: a.status, last_heartbeat: a.last_heartbeat, version: a.version || null, camera_states: a.camera_states || [] };
  if (SB()) ok(await sb().from('agents').upsert(row, { onConflict: 'id' }));
  else mem.agent = { ...row, created_at: mem.agent?.created_at || now() };
}

// ---- recordings (metadata only; files live on the local agent / storage service)
export async function listRecordings(f = {}) {
  const { page: p, size } = page(f);
  if (SB()) {
    let q = sb().from('recordings').select('*, cameras(name)', { count: 'exact' }).order('created_at', { ascending: false });
    if (f.camera) q = q.eq('camera_id', f.camera);
    if (f.q) q = q.ilike('file_name', like(f.q));
    const { data, error, count } = await q.range((p - 1) * size, p * size - 1);
    if (error) throw error;
    return { items: data.map(({ cameras, ...r }) => ({ ...r, camera_name: cameras?.name || null })), total: count ?? 0, page: p, pageSize: size };
  }
  let r = mem.recordings.map((x) => ({ ...x, camera_name: mem.cameras.find((c) => c.id === x.camera_id)?.name || null }));
  if (f.camera) r = r.filter((x) => x.camera_id === f.camera);
  if (f.q) r = r.filter((x) => x.file_name.toLowerCase().includes(String(f.q).toLowerCase()));
  return { items: r.slice((p - 1) * size, p * size), total: r.length, page: p, pageSize: size };
}
export async function deleteRecording(id) {
  if (SB()) return ok(await sb().from('recordings').delete().eq('id', id).select('id')).length > 0;
  const i = mem.recordings.findIndex((r) => r.id === id);
  if (i < 0) return false;
  mem.recordings.splice(i, 1);
  return true;
}

export async function touchUser(email) {
  if (!SB()) return;
  try { ok(await sb().from('users').upsert({ email }, { onConflict: 'email' })); } catch (e) { console.error('[user]', e.message); }
}
