// Run: npm run bridge:selftest   — exercises the bridge against a SIMULATED V380 (no camera needed).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { V380Bridge } from '../v380-bridge.js';
import { validateJpeg } from '../v380-protocol.js';
import { startMock, FIXTURE } from './mock-v380.js';

let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (port, p, cb) => new Promise((resolve) => { const req = http.get({ host: '127.0.0.1', port, path: p }, (res) => { const chunks = []; res.on('data', (d) => { chunks.push(d); cb?.(res, Buffer.concat(chunks), req); }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })); res.on('close', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })); }); req.on('error', () => resolve({ status: 0 })); });
const mk = (mock, over = {}) => new V380Bridge({ host: '127.0.0.1', port: mock.port, deviceId: 12345678, username: '12345678', password: 'secret1', httpPort: 0, token: 'tok-abc', idleMs: 400, probeIntervalMs: 0, ...over }, null);

// 1. wrong password -> auth kind, blocked, never "verified"
let mock = await startMock(); let b = mk(mock, { password: 'wrong' });
let r = await b.verifyOnce(3000);
check('wrong password rejected as auth error', !r.ok && r.kind === 'auth' && /invalid password/.test(r.error), r.error);
check('rejected login is not reported verified', !b.getState().verified && b.getState().phase === 'auth_rejected');
r = await b.verifyOnce(3000);
check('no repeated login attempts while blocked', mock.stats.auths === 1, `auth attempts=${mock.stats.auths}`);
await b.stop(); await mock.close();

// 2. good credentials -> verified frames; HTTP behaviour
mock = await startMock(); b = mk(mock); await b.start();
r = await b.verifyOnce(5000);
check('verifyOnce receives a structurally valid JPEG', r.ok && r.width === 640 && r.height === 480, JSON.stringify(r));
check('frame decrypts byte-for-byte', Buffer.compare(b.getLastJpeg(), FIXTURE) === 0);
check('validateJpeg rejects garbage', validateJpeg(Buffer.alloc(500, 1)) === null);
check('not published without publicUrl', b.getState().verified && b.getState().publishedUrl === null);
b.cfg.publicUrl = 'https://cam.example.com';
check('published URL is https + token only when verified', b.getState().publishedUrl === 'https://cam.example.com/stream?t=tok-abc');
const port = b.cfg.httpPort;
check('/health open, leaks no secrets', (await get(port, '/health')).status === 200 && !(await get(port, '/health')).body.toString().includes('tok-abc'));
check('/stream without token -> 401', (await get(port, '/stream')).status === 401);
check('/stream wrong token -> 401', (await get(port, '/stream?t=nope')).status === 401);
let got = null;
await get(port, '/stream?t=tok-abc&quality=high&_r=1', (res, buf, req) => { const i = buf.indexOf('\r\n\r\n'); if (i > 0 && buf.length > i + 4 + FIXTURE.length) { got = { ct: res.headers['content-type'], jpeg: buf.subarray(i + 4, i + 4 + FIXTURE.length) }; req.destroy(); } });
check('/stream is multipart MJPEG with identical JPEG', got && /multipart\/x-mixed-replace/.test(got.ct) && Buffer.compare(got.jpeg, FIXTURE) === 0);
const snap = await get(port, '/snapshot?t=tok-abc');
check('/snapshot returns the JPEG', snap.status === 200 && Buffer.compare(snap.body, FIXTURE) === 0);
await sleep(900);
check('camera session released after viewers leave (idle)', mock.stats.open === 0, `open sockets=${mock.stats.open}`);
await b.stop(); await mock.close();

// 3. H.264-style payload -> unsupported, never "verified"
mock = await startMock({ codec: 'h264' }); b = mk(mock);
r = await b.verifyOnce(5000);
check('non-JPEG video reported unsupported, not verified', !r.ok && !b.getState().verified && b.getState().phase === 'unsupported_codec', b.getState().lastError?.slice(0, 90));
await b.stop(); await mock.close();

// 4. camera unreachable
b = mk({ port: 1 });
r = await b.verifyOnce(2000);
check('unreachable camera -> network error, not verified', !r.ok && r.kind === 'network' && !b.getState().verified, r.error);
await b.stop();
// 5. empty password works only when the camera accepts it; unknown result code is NOT an auth rejection
mock = await startMock({ password: '' }); b = mk(mock, { password: '' });
r = await b.verifyOnce(4000);
check('empty password accepted by a passwordless simulated camera', r.ok);
await b.stop(); await mock.close();
mock = await startMock({ unknownResult: true }); b = mk(mock);
r = await b.verifyOnce(3000);
check('unknown login result is a protocol error, not auth', !r.ok && r.kind === 'protocol', r.error);
await b.stop(); await mock.close();

// 6. persistent backoff: same credentials never retried across restarts; changed credentials are allowed
const blockFile = path.join(os.tmpdir(), `wt-block-${process.pid}.json`); fs.rmSync(blockFile, { force: true });
function existsBlock() { return fs.existsSync(blockFile); }
mock = await startMock();
let b1 = mk(mock, { password: 'wrong', blockFile }); await b1.verifyOnce(3000); await b1.stop();
let b2 = mk(mock, { password: 'wrong', blockFile }); r = await b2.verifyOnce(3000); await b2.stop();
check('same rejected credentials not retried after restart', !r.ok && mock.stats.auths === 1 && /blocked/.test(r.error), `auth attempts=${mock.stats.auths}`);
let b3 = mk(mock, { password: 'secret1', blockFile }); r = await b3.verifyOnce(4000); await b3.stop();
check('changed credentials get a fresh single attempt', r.ok && mock.stats.auths === 2);
fs.rmSync(blockFile, { force: true }); await mock.close();
// 7. H.264 capture + analysis + stream-copy remux against a SIMULATED H.264 camera (real x264 data, invented inner header)
mock = await startMock({ codec: 'h264real' });
const { capture } = await import('../capture.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-cap-'));
const cap = await capture({ host: '127.0.0.1', port: mock.port, cred: { deviceId: 12345678, username: '12345678', password: 'secret1' }, seconds: 2, outDir: dir });
check('capture analysis: Annex B, SPS 320x240, IDR found', cap.A.startCode4 === cap.A.frames && cap.A.sps?.width === 320 && cap.A.idrFrames.length >= 1, `${cap.frames} frames`);
const mp4 = fs.readFileSync(path.join(dir, 'sample.mp4'));
check('remuxed sample.mp4 has ftyp/moov/moof/mdat', ['ftyp', 'moov', 'moof', 'mdat'].every((t) => mp4.includes(t)));
check('capture output contains no credentials', !fs.readdirSync(dir).some((f) => /secret1|12345678/.test(fs.readFileSync(path.join(dir, f), 'latin1'))));
fs.rmSync(dir, { recursive: true, force: true }); await mock.close();
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll simulated checks passed (protocol logic only; real camera still unverified).');
process.exit(fails ? 1 : 0);
