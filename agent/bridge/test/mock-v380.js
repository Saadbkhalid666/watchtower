// SIMULATED V380 camera, written from PROTOCOL.md. Proves the bridge logic only — NOT a real camera.
import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { splitNals } from '../h264.js';
import path from 'node:path';

const SK = Buffer.from('macrovideo+*#!^@');
const dec = (k, d) => { const c = crypto.createDecipheriv('aes-128-ecb', k, null); c.setAutoPadding(false); return Buffer.concat([c.update(d), c.final()]); };
const enc = (k, d) => { const c = crypto.createCipheriv('aes-128-ecb', k, null); c.setAutoPadding(false); return Buffer.concat([c.update(d), c.final()]); };
export const FIXTURE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixture.jpg'));

// Real x264 stream, grouped into access units (SPS/PPS repeat before each IDR).
export function h264Units() {
  const nals = splitNals(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixture.h264'))), units = [];
  let cur = [];
  for (const n of nals) { const t = n[0] & 31; if ((t === 7 || (t === 1 || t === 5) ) && cur.some((x) => [1, 5].includes(x[0] & 31))) { units.push(cur); cur = []; } cur.push(n); }
  if (cur.length) units.push(cur);
  return units.map((u) => Buffer.concat(u.flatMap((n) => [Buffer.from([0, 0, 0, 1]), n])));
}

export function startMock({ deviceId = 12345678, password = 'secret1', codec = 'jpeg', fps = 15, unknownResult = false } = {}) {
  const stats = { auths: 0, streams: 0, open: 0 }, socks = new Set(), units = codec === 'h264real' ? h264Units() : [];
  const server = net.createServer((sock) => {
    stats.open++; socks.add(sock); sock.on('close', () => { stats.open--; socks.delete(sock); }); sock.on('error', () => {});
    let buf = Buffer.alloc(0), mode = 'auth', timer = null;
    sock.on('close', () => clearInterval(timer));
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const cmd = buf.length >= 4 ? buf.readUInt32LE(0) : 0;
      if (mode === 'auth' && cmd === 1167 && buf.length >= 520) {
        stats.auths++;
        const rk = buf.subarray(81, 97), pw = dec(SK, dec(rk, buf.subarray(97, 145))).toString('ascii').replace(/\0+$/, '');
        const user = buf.subarray(49, 81).toString('ascii').replace(/\0+$/, '');
        const r = Buffer.alloc(64); r.writeUInt32LE(1168, 0);
        r.writeUInt32LE(unknownResult ? 1099 : buf.readUInt32LE(13) !== deviceId ? 1018 : user !== String(deviceId) ? 1011 : pw !== password ? 1012 : 1001, 4);
        r[12] = 31; r.writeUInt32LE(64370, 13); r.writeUInt32LE(7, 17);
        sock.write(r); buf = Buffer.alloc(0);
      } else if (mode === 'auth' && cmd === 301 && buf.length >= 256) {
        if (buf.readUInt32LE(14) !== 64370) { sock.destroy(); return; }
        stats.streams++;
        const r = Buffer.alloc(64); r.writeUInt32LE(401, 0); r.writeUInt16LE(20, 8); r.writeUInt32LE(640, 10); r.writeUInt32LE(480, 14); r.writeUInt32LE(1400, 18);
        sock.write(r); mode = 'wait303'; buf = buf.subarray(256);
      } else if (mode === 'wait303' && buf.length >= 256 && buf.readUInt32LE(0) === 303) {
        mode = 'stream'; buf = Buffer.alloc(0); let id = 0;
        const key = Buffer.alloc(16); key.writeUInt32LE(64370, 0); key.writeBigUInt64LE(0x618123462c14795cn, 4); key.writeUInt32LE(0x82800df0, 12);
        timer = setInterval(() => {
          const au = codec === 'h264real' ? units[id % units.length] : null;
          const body = codec === 'jpeg' ? Buffer.from(FIXTURE) : au ? Buffer.from(au) : Buffer.concat([Buffer.from([0, 0, 0, 1, 0x67]), crypto.randomBytes(3000)]);
          for (let o = 0; o + 64 <= body.length; o += 80) enc(key, body.subarray(o, o + 64)).copy(body, o);
          const inner = Buffer.alloc(16); inner.writeUInt32LE(id + 1, 0); inner.writeUInt32LE(1000 + id * 67, 4); id++; // SIMULATED header layout (real layout unknown)
          const full = Buffer.concat([inner, body]), n = Math.ceil(full.length / 1000);
          const out = [Buffer.from([0x7f, 0x5b, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 1, 2])]; // control fragment (ignored)
          for (let i = 0; i < n; i++) {
            const p = full.subarray(i * 1000, (i + 1) * 1000), h = Buffer.alloc(12);
            h[0] = 0x7f; h[1] = codec === 'h264real' ? (((id - 1) % units.length) === 0 ? 0x00 : 0x01) : 0x09; h.writeUInt16LE(n, 3); h.writeUInt16LE(i, 5); h.writeUInt16LE(p.length, 7);
            out.push(h, p);
          }
          sock.write(Buffer.concat(out));
        }, 1000 / fps);
      }
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ port: server.address().port, stats, close: () => new Promise((x) => { socks.forEach((k) => k.destroy()); server.close(x); }) })));
}
