/**
 * V380 ("macrovideo") LAN protocol client — TCP :8800. Zero dependencies.
 * Protocol per 26medias/V380-wifi-camera-reverse-engineering (PROTOCOL.md), itself derived from PyanSofyan/V380Decoder.
 * Verified against that documentation (simulated camera) only — NOT yet against your physical camera.
 * Never logs or emits the password. Little-endian throughout.
 */
import net from 'node:net';
import dgram from 'node:dgram';
import os from 'node:os';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const SK = Buffer.from('macrovideo+*#!^@', 'ascii'); // fixed key shared by all cameras of the family
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const AUTH_RESULTS = { 1011: 'invalid username', 1012: 'invalid password', 1018: 'invalid device id' };
const VIDEO_TYPES = new Set([0x09, 0x00, 0x01, 0x28, 0x29]);

/** kind: network | auth | protocol | unsupported */
export class V380Error extends Error {
  constructor(message, kind = 'protocol', code = null) { super(message); this.name = 'V380Error'; this.kind = kind; this.code = code; }
}

const ecb = (enc, key, data) => {
  const c = (enc ? crypto.createCipheriv : crypto.createDecipheriv)('aes-128-ecb', key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
};

export function obfuscatePassword(pw) {
  const rk = Buffer.from(Array.from({ length: 16 }, () => ALNUM.charCodeAt(crypto.randomInt(ALNUM.length))));
  const pad = Buffer.alloc(48);
  Buffer.from(pw, 'ascii').copy(pad, 0, 0, 48);
  return Buffer.concat([rk, ecb(true, rk, ecb(true, SK, pad))]); // rk || 48 bytes
}

export function mediaKey(ticket) {
  const k = Buffer.alloc(16);
  k.writeUInt32LE(ticket >>> 0, 0); k.writeBigUInt64LE(0x618123462c14795cn, 4); k.writeUInt32LE(0x82800df0, 12);
  return k;
}

/** Decrypts in place: 64 of every 80 bytes are AES-ECB ciphertext (deviceVersion > 30). */
export function decryptVideo(buf, key) {
  for (let o = 0; o + 64 <= buf.length; o += 80) ecb(false, key, buf.subarray(o, o + 64)).copy(buf, o);
  return buf;
}

/** Structural JPEG check (SOI, SOF dimensions, EOI). Returns {width,height} or null. */
export function validateJpeg(b) {
  if (b.length < 200 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let end = b.length;
  while (end > 2 && b[end - 1] === 0) end--;
  if (b[end - 2] !== 0xff || b[end - 1] !== 0xd9) return null;
  let i = 2;
  while (i + 4 <= end) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      const height = b.readUInt16BE(i + 5), width = b.readUInt16BE(i + 7);
      return width > 0 && height > 0 && width <= 8192 && height <= 8192 ? { width, height } : null;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function connect(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port });
    s.setNoDelay(true);
    const t = setTimeout(() => { s.destroy(); reject(new V380Error(`connect to ${host}:${port} timed out`, 'network')); }, timeoutMs);
    s.once('connect', () => { clearTimeout(t); resolve(s); });
    s.once('error', (e) => { clearTimeout(t); reject(new V380Error(`connect to ${host}:${port} failed: ${e.code || e.message}`, 'network')); });
  });
}

function readAtLeast(sock, n, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const done = (fn, v) => { clearTimeout(t); sock.off('data', onData); sock.off('error', onErr); sock.off('close', onClose); fn(v); };
    const onData = (d) => { buf = Buffer.concat([buf, d]); if (buf.length >= n) done(resolve, buf); };
    const onErr = (e) => done(reject, new V380Error(`socket error: ${e.code || e.message}`, 'network'));
    const onClose = () => done(reject, new V380Error('camera closed the connection', 'network'));
    const t = setTimeout(() => done(reject, new V380Error('camera did not answer in time', 'network')), timeoutMs);
    sock.on('data', onData); sock.on('error', onErr); sock.on('close', onClose);
  });
}

function buildAuth({ deviceId, username, password }) {
  const c = Buffer.alloc(520);
  c.writeUInt32LE(1167, 0); c.writeUInt32LE(120, 4); c[8] = 31; c.writeUInt32LE(1, 9); c.writeUInt32LE(deviceId >>> 0, 13);
  Buffer.from(username, 'ascii').copy(c, 49, 0, 32);
  obfuscatePassword(password).copy(c, 81);
  return c;
}

/** One login attempt. Returns {ticket, session, deviceVersion}; throws V380Error(kind 'auth') on 1011/1012/1018. */
export async function authenticate({ host, port = 8800, deviceId, username, password, timeoutMs = 5000 }) {
  const s = await connect(host, port, timeoutMs);
  try {
    s.write(buildAuth({ deviceId, username, password }));
    const r = await readAtLeast(s, 60, timeoutMs);
    if (r.readUInt32LE(0) !== 1168) throw new V380Error(`unexpected reply command ${r.readUInt32LE(0)} (expected 1168) — not a V380 service?`);
    const result = r.readUInt32LE(4);
    if (result !== 1001) {
      if (AUTH_RESULTS[result]) throw new V380Error(`camera rejected login: ${AUTH_RESULTS[result]}`, 'auth', result);
      throw new V380Error(`camera replied with unrecognised login result ${result} (not a known accept/reject code)`, 'protocol', result);
    }
    return { deviceVersion: r[12], ticket: r.readUInt32LE(13), session: r.readUInt32LE(17) };
  } finally { s.destroy(); }
}

/** Sends ONE deliberately invalid login to learn whether :8800 speaks this protocol (reply 1168 + 1011/1012/1018). */
export async function probeFamily({ host, port = 8800, deviceId = 0, timeoutMs = 5000 }) {
  try { await authenticate({ host, port, deviceId, username: String(deviceId), password: '', timeoutMs }); return { v380: true, result: 1001 }; }
  catch (e) { return e.kind === 'auth' ? { v380: true, result: e.code, meaning: AUTH_RESULTS[e.code] } : { v380: false, error: e.message }; }
}

/** UDP broadcast discovery (NVDEVSEARCH). Unreliable on some units; returns [{mac, ip, deviceId, port}]. */
export function discover({ timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    const found = new Map();
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const finish = () => { try { s.close(); } catch {} resolve([...found.values()]); };
    s.on('error', finish);
    s.on('message', (m) => {
      const p = m.toString('ascii').split('^');
      if (p[0] === 'NVDEVRESULT' && p.length >= 13) found.set(p[2], { mac: p[2].toLowerCase(), ip: p[3], deviceId: p[12], port: Number(p[9]) || 8800 });
    });
    s.bind(() => {
      try { s.setBroadcast(true); } catch {}
      const targets = new Set(['255.255.255.255']);
      for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) {
        if (i.family !== 'IPv4' || i.internal) continue;
        const a = i.address.split('.').map(Number), m = i.netmask.split('.').map(Number);
        targets.add(a.map((x, k) => (x & m[k]) | (~m[k] & 255)).join('.'));
      }
      const msg = Buffer.from('NVDEVSEARCH^100', 'ascii');
      const send = () => targets.forEach((t) => { try { s.send(msg, 10008, t); } catch {} });
      send(); const iv = setInterval(send, 500);
      setTimeout(() => { clearInterval(iv); finish(); }, timeoutMs);
    });
  });
}

/**
 * Live session: auth -> stream login (301) -> start (303) -> reassemble/decrypt fragments.
 * Events: 'info'({deviceVersion,commVersion,width,height}), 'frame'(jpegBuffer,{width,height}),
 *         'unsupported'(message), 'close'(reason). start() rejects with V380Error.
 */
export class V380Session extends EventEmitter {
  constructor({ host, port = 8800, deviceId, username, password, quality = 1, timeoutMs = 5000, firstFrameMs = 10000, stallMs = 8000 }) {
    super();
    Object.assign(this, { host, port, deviceId, username, password, quality, timeoutMs, firstFrameMs, stallMs });
    this.sock = null; this.closed = false; this.frames = 0; this.typeCounts = {};
  }

  async start() {
    const auth = await authenticate(this);
    const s = (this.sock = await connect(this.host, this.port, this.timeoutMs));
    const c = Buffer.alloc(256);
    c.writeUInt32LE(301, 0); c.writeUInt32LE(this.deviceId >>> 0, 4); c.writeUInt16LE(20, 12); c.writeUInt32LE(auth.ticket >>> 0, 14);
    c.writeUInt32LE(4096, 22); c.writeUInt32LE(this.quality, 26); // 4096 = audio off
    s.write(c);
    const r = await readAtLeast(s, 26, this.timeoutMs).catch((e) => { this.stop(); throw e; });
    if (r.readUInt32LE(0) !== 401) { this.stop(); throw new V380Error(`unexpected stream-login reply ${r.readUInt32LE(0)} (expected 401)`); }
    const result = r.readInt32LE(4);
    if (result === -11 || result === -12) { this.stop(); throw new V380Error(`stream login refused (result ${result})`, 'auth', result); }
    const info = { deviceVersion: auth.deviceVersion, commVersion: r.readUInt16LE(8), width: r.readUInt32LE(10), height: r.readUInt32LE(14) };
    this.info = info; this.emit('info', info);
    this.key = auth.deviceVersion > 30 ? mediaKey(auth.ticket) : null;
    const go = Buffer.alloc(256); go.writeUInt32LE(303, 0); go.writeUInt16LE(0x3001, 4);
    s.write(go);
    this._pump(s);
  }

  _pump(s) {
    let acc = Buffer.alloc(0), frags = [], expect = 0, bad = 0, lastFrame = Date.now();
    const begun = Date.now();
    const close = (why) => { if (this.closed) return; this.closed = true; clearInterval(wd); try { s.destroy(); } catch {} this.emit('close', why); };
    this._close = close;
    const wd = setInterval(() => {
      if (this.frames === 0 && Date.now() - begun > this.firstFrameMs) close(`no verified video frame within ${this.firstFrameMs / 1000}s`);
      else if (this.frames > 0 && Date.now() - lastFrame > this.stallMs) close(`no frames for ${this.stallMs / 1000}s (camera stalled or phone app took the session)`);
    }, 1000);
    s.on('error', (e) => close(`socket error: ${e.code || e.message}`));
    s.on('close', () => close('camera closed the stream'));
    s.on('data', (chunk) => {
      acc = acc.length ? Buffer.concat([acc, chunk]) : chunk;
      if (acc.length > 2_000_000) acc = Buffer.alloc(0);
      while (acc.length >= 12) {
        if (acc[0] !== 0x7f) { const n = acc.indexOf(0x7f, 1); acc = n < 0 ? Buffer.alloc(0) : acc.subarray(n); continue; }
        const type = acc[1], total = acc.readUInt16LE(3), cur = acc.readUInt16LE(5), len = acc.readUInt16LE(7);
        if (len === 0 || len > 20000 || total === 0 || cur >= total) { acc = acc.subarray(1); continue; }
        if (acc.length < 12 + len) break;
        const payload = Buffer.from(acc.subarray(12, 12 + len));
        acc = acc.subarray(12 + len);
        this.typeCounts[type] = (this.typeCounts[type] || 0) + 1; // every fragment type seen (diagnostics)
        if (!VIDEO_TYPES.has(type)) continue;
        if (cur === 0) { frags = []; expect = total; }
        if (cur !== frags.length || total !== expect) { frags = []; continue; } // lost a fragment: wait for next frame start
        frags.push(payload);
        if (cur !== total - 1) continue;
        const full = Buffer.concat(frags), fragLens = frags.map((f) => f.length); frags = [];
        if (full.length < 17) continue;
        const body = full.subarray(16); // strip 16-byte inner frame header
        if (this.key) decryptVideo(body, this.key);
        if (this.listenerCount('rawframe')) this.emit('rawframe', { type, inner: Buffer.from(full.subarray(0, 16)), body: Buffer.from(body), frags: fragLens, t: Date.now() });
        const dim = validateJpeg(body);
        if (dim) { bad = 0; this.frames++; lastFrame = Date.now(); this.emit('frame', Buffer.from(body), dim); continue; }
        if (++bad === 3 && this.frames === 0) {
          const h = body.subarray(0, 4).toString('hex'), nal = /^0000(01|0001)/.test(h);
          this.emit('unsupported', `camera logged in but frames are not JPEG (first bytes ${h}, frame type 0x${type.toString(16)}, deviceVersion ${this.info.deviceVersion}, commVersion ${this.info.commVersion})${nal ? ' — looks like H.264/H.265, run `npm run bridge:capture` to analyse it; browser playback needs the H.264 remux path' : ' — unknown payload or an encryption variant this client does not support'}`);
        }
      }
    });
  }

  stop() { if (this._close) this._close('stopped'); else { this.closed = true; try { this.sock?.destroy(); } catch {} } }
}
