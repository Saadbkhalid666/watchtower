import { execFile } from 'node:child_process';
import net from 'node:net';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Lightweight single-packet ICMP reachability check (no aggressive scanning). */
export async function pingHost(host, timeoutMs = 2000) {
  const isWin = process.platform === 'win32';
  const args = isWin
    ? ['-n', '1', '-w', String(Math.max(500, timeoutMs)), host]
    : ['-c', '1', '-W', String(Math.max(1, Math.ceil(timeoutMs / 1000))), host];

  const t0 = Date.now();
  try {
    const { stdout } = await execFileAsync('ping', args, {
      timeout: timeoutMs + 1000,
      windowsHide: true,
    });
    const match = /time[=<]\s*(\d+(?:\.\d+)?)\s*ms/i.exec(stdout || '');
    return {
      reachable: true,
      rttMs: match ? Math.round(Number(match[1])) : Date.now() - t0,
    };
  } catch {
    return { reachable: false, rttMs: null };
  }
}

/** Non-destructive TCP connect check that closes immediately after handshake. */
export function probeTcpPort(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const started = Date.now();
    let settled = false;

    const finish = (open, reason) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        open,
        latencyMs: open ? Date.now() - started : null,
        reason,
      });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true, 'open'));
    socket.once('timeout', () => finish(false, 'timeout'));
    socket.once('error', (err) => finish(false, err?.code || err?.message || 'error'));
    socket.connect(port, host);
  });
}

/** Reads the OS ARP cache for a host's MAC (populated after any traffic to it). Returns lowercase aa:bb:.. or null. */
export async function lookupMac(host) {
  try {
    const win = process.platform === 'win32';
    const { stdout } = await execFileAsync('arp', win ? ['-a', host] : ['-n', host], { timeout: 3000, windowsHide: true });
    const re = new RegExp(`(^|\\s)${host.replace(/\./g, '\\.')}(\\s|$)`);
    const line = String(stdout).split(/\r?\n/).find((l) => re.test(l)) || '';
    const m = /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i.exec(line);
    return m ? m[0].toLowerCase().replace(/-/g, ':') : null;
  } catch {
    return null;
  }
}

/** LAN presence: ping and/or ARP entry, with MAC identity check when an expected MAC is configured. */
export async function lanCheck(host, expectedMac, timeoutMs) {
  const ping = await pingHost(host, timeoutMs);
  const mac = await lookupMac(host); // after ping so the ARP cache is warm
  const reachable = ping.reachable || mac !== null;
  const expected = expectedMac ? expectedMac.toLowerCase().replace(/-/g, ':') : null;
  const macMismatch = Boolean(expected && mac && mac !== expected);
  return { reachable, rttMs: ping.rttMs, mac, macVerified: Boolean(expected && mac === expected), macMismatch };
}

export function latencyToQuality(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return null;
  if (ms < 50) return 'good';
  if (ms < 150) return 'fair';
  return 'poor';
}

/** Verifies an optional local HTTP/HTTPS stream bridge yields real video/JPEG bytes. */
export async function verifyHttpStream(url, timeoutMs = 3000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) {
      return { ok: false, streamType: 'none', reason: `Bridge HTTP ${res.status}` };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const isMjpeg = ct.includes('multipart/x-mixed-replace') || ct.includes('image/jpeg');
    const isVideo = ct.includes('video/mp4') || ct.includes('video/webm') || ct.includes('mpegurl');
    if (!isMjpeg && !isVideo) {
      return { ok: false, streamType: 'none', reason: `Unsupported content-type "${ct || 'none'}"` };
    }
    const reader = res.body?.getReader();
    if (!reader) {
      return { ok: false, streamType: 'none', reason: 'Empty response body' };
    }
    const { value, done } = await reader.read();
    if (done || !value || value.length < 16) {
      return { ok: false, streamType: 'none', reason: 'No stream bytes received' };
    }
    return {
      ok: true,
      streamType: isMjpeg ? 'mjpeg' : 'video',
      latencyMs: Date.now() - t0,
      reason: 'Stream bytes verified',
    };
  } catch (err) {
    return {
      ok: false,
      streamType: 'none',
      reason: err?.name === 'AbortError' ? 'Stream verification timed out' : err?.message || 'Stream unreachable',
    };
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

/** Base adapter interface for WATCHTOWER local camera integrations. */
export class BaseCamera {
  constructor({ id, name, model, host, mac = null, timeoutMs = 2500, streamUrl = null, logger }) {
    this.mac = mac;
    this.id = id;
    this.name = name;
    this.model = model;
    this.host = host;
    this.timeoutMs = timeoutMs;
    this.configuredStreamUrl = streamUrl;
    this.logger = logger;

    this.state = {
      id,
      name,
      model,
      host,
      status: 'offline',
      streamUrl: null,
      streamType: 'none',
      quality: null,
      reason: 'Not checked yet',
      lastCheckedAt: null,
      lastOnlineAt: null,
      diagnostics: {},
    };
  }

  async initialize() {
    this.logger?.info(`Initialized ${this.model} adapter`, { id: this.id, host: this.host });
  }

  getStatus() {
    return { ...this.state, diagnostics: { ...this.state.diagnostics } };
  }

  getStream() {
    return {
      available: Boolean(this.state.streamUrl && this.state.streamType !== 'none'),
      streamUrl: this.state.streamUrl,
      streamType: this.state.streamType,
      quality: this.state.quality,
      reason: this.state.reason,
    };
  }

  async healthCheck() {
    throw new Error(`${this.constructor.name} must implement healthCheck()`);
  }

  async disconnect() {
    // Subclasses with persistent sockets override this to close cleanly.
  }

  _updateState(patch) {
    const now = new Date().toISOString();
    const nextStatus = patch.status ?? this.state.status;
    this.state = {
      ...this.state,
      ...patch,
      lastCheckedAt: now,
      lastOnlineAt: nextStatus === 'online' ? now : this.state.lastOnlineAt,
    };
    return this.getStatus();
  }
}
