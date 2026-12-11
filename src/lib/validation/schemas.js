const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
export const STREAM_TYPES = ['none', 'mjpeg', 'video'];
export const DEFAULT_SETTINGS = {
  appName: 'WATCHTOWER', theme: 'dark', timeFormat: '24h', dateFormat: 'DD/MM/YYYY', timeZone: 'Asia/Karachi',
  reconnect: { auto: true, intervalSec: 5, maxAttempts: 5 }, streamQuality: 'auto',
  notifications: { cameraOffline: true, agentOffline: true, recovery: true }, agentEndpoint: '', agentName: 'Home Agent',
};
export const mergeSettings = (s = {}) => ({ ...DEFAULT_SETTINGS, ...s, reconnect: { ...DEFAULT_SETTINGS.reconnect, ...s.reconnect }, notifications: { ...DEFAULT_SETTINGS.notifications, ...s.notifications } });

export function checkStreamUrl(v) {
  let u;
  try { u = new URL(v); } catch { return 'Enter a valid URL'; }
  if (u.protocol === 'rtsp:' || u.protocol === 'rtsps:') return 'RTSP cannot play in a browser — expose it through a bridge as MJPEG or HLS/MP4 over http(s)';
  if (!['http:', 'https:'].includes(u.protocol)) return 'URL must start with http:// or https://';
  if (u.username || u.password) return 'Do not embed credentials in the URL';
  if (v.length > 500) return 'URL is too long';
  return null;
}
export const isIPv4 = (v) => IPV4.test(v);

const str = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;

export function validateCamera(b, { partial = false } = {}) {
  const e = {}, o = {}, has = (k) => b[k] !== undefined;
  if (!partial || has('name')) str(b.name, 2, 60) ? (o.name = b.name.trim()) : (e.name = 'Name must be 2–60 characters');
  if (!partial || has('model')) str(b.model, 1, 40) ? (o.model = b.model.trim()) : (e.model = 'Model is required (max 40 characters)');
  if (!partial || has('local_ip')) (typeof b.local_ip === 'string' && IPV4.test(b.local_ip.trim())) ? (o.local_ip = b.local_ip.trim()) : (e.local_ip = 'Enter a valid IPv4 address, e.g. 192.168.1.3');
  if (has('enabled')) typeof b.enabled === 'boolean' ? (o.enabled = b.enabled) : (e.enabled = 'Must be true or false');
  if (has('stream_type')) STREAM_TYPES.includes(b.stream_type) ? (o.stream_type = b.stream_type) : (e.stream_type = 'Unsupported stream type');
  if (has('stream_endpoint')) {
    const v = String(b.stream_endpoint ?? '').trim();
    if (!v) o.stream_endpoint = null; else { const r = checkStreamUrl(v); r ? (e.stream_endpoint = r) : (o.stream_endpoint = v); }
  }
  if (has('description')) { const v = String(b.description ?? '').trim(); v.length > 300 ? (e.description = 'Max 300 characters') : (o.description = v || null); }
  if (o.stream_endpoint && (o.stream_type === 'none' || (!partial && !o.stream_type))) e.stream_type = 'Choose MJPEG or Video for the stream endpoint';
  if (!partial && !o.stream_type && !e.stream_type) o.stream_type = 'none';
  return Object.keys(e).length ? { errors: e } : { values: o };
}

export function validateSettings(b) {
  const e = {}, o = {};
  const set = (k, ok, val = b[k]) => (b[k] === undefined ? 0 : ok ? (o[k] = val) : (e[k] = 'Invalid value'));
  set('appName', str(b.appName, 2, 30), String(b.appName).trim());
  set('theme', ['dark', 'midnight'].includes(b.theme));
  set('timeFormat', ['12h', '24h'].includes(b.timeFormat));
  set('dateFormat', ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(b.dateFormat));
  set('timeZone', (() => { try { new Intl.DateTimeFormat('en', { timeZone: b.timeZone }); return typeof b.timeZone === 'string'; } catch { return false; } })());
  set('streamQuality', ['auto', 'low', 'high'].includes(b.streamQuality));
  set('agentName', str(b.agentName, 2, 40), String(b.agentName).trim());
  if (b.agentEndpoint !== undefined) {
    const v = String(b.agentEndpoint).trim();
    if (!v) o.agentEndpoint = ''; else { let u; try { u = new URL(v); } catch {} u && u.protocol === 'https:' && !u.username ? (o.agentEndpoint = v.replace(/\/$/, '')) : (e.agentEndpoint = 'Must be a valid https:// URL without credentials'); }
  }
  if (b.reconnect !== undefined) {
    const r = b.reconnect || {};
    if (typeof r.auto === 'boolean' && Number.isInteger(r.intervalSec) && r.intervalSec >= 2 && r.intervalSec <= 60 && Number.isInteger(r.maxAttempts) && r.maxAttempts >= 0 && r.maxAttempts <= 20) o.reconnect = { auto: r.auto, intervalSec: r.intervalSec, maxAttempts: r.maxAttempts };
    else e.reconnect = 'Interval must be 2–60 s and attempts 0–20';
  }
  if (b.notifications !== undefined) {
    const n = b.notifications || {};
    ['cameraOffline', 'agentOffline', 'recovery'].every((k) => typeof n[k] === 'boolean') ? (o.notifications = { cameraOffline: n.cameraOffline, agentOffline: n.agentOffline, recovery: n.recovery }) : (e.notifications = 'Invalid value');
  }
  if (!Object.keys(e).length && !Object.keys(o).length) e.body = 'No valid settings supplied';
  return Object.keys(e).length ? { errors: e } : { values: o };
}

export function validateLogin(b) {
  const e = {}, email = typeof b.email === 'string' ? b.email.trim() : '', password = typeof b.password === 'string' ? b.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) e.email = 'Enter a valid email address';
  if (!password || password.length > 200) e.password = 'Enter your password';
  return Object.keys(e).length ? { errors: e } : { values: { email, password, remember: b.remember === true } };
}
