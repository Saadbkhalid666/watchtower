// Standalone bridge tools — need NO WATCHTOWER_API_URL / AGENT_TOKEN / backend.
// Run from agent/:  npm run bridge:discover | bridge:compat | bridge:probe | bridge:serve
import fs from 'node:fs';
import { loadCameraConfig } from '../config.js';
import { createLogger } from '../logger.js';
import { V380Bridge, credFingerprint, readBlock, writeBlock } from './v380-bridge.js';
import { discover, authenticate } from './v380-protocol.js';

const cmd = process.argv[2];
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const die = (m) => { console.error(m); process.exit(1); };
if (!['discover', 'compat', 'probe', 'serve', 'capture'].includes(cmd)) die('Usage: node bridge/cli.js discover | compat | probe [--out file.jpg] | capture [--seconds 8] [--out dir] | serve');

let cfg;
try { cfg = loadCameraConfig(); } catch (e) { die(`Config error: ${e.message}`); }
const v = cfg.cameras.v380, b = v.bridge;
const logger = createLogger({ level: 'info', secrets: [b.password, b.token].filter(Boolean) });
const needCreds = () => { if (!b.enabled) die(`V380 credentials incomplete: ${b.credentialIssue}`); };
const idLine = `device ${b.deviceId}, username "${b.username}"${b.username === String(b.deviceId) ? ' (= device id, the default)' : ''}, password ${b.password ? 'set' : 'EMPTY'}`;

if (cmd === 'discover') {
  console.log('Broadcasting NVDEVSEARCH on the LAN (3s). No login is attempted.');
  const list = await discover({ timeoutMs: 3000 });
  if (!list.length) console.log('No camera answered (discovery is unreliable on some units). Use the Device ID from the V380 app instead.');
  for (const d of list) console.log(`${d.mac === v.mac ? '>>' : '  '} ip=${d.ip} mac=${d.mac} deviceId=${d.deviceId} port=${d.port}${d.mac === v.mac ? '   <- your V380 (MAC matches)' : ''}`);
} else if (cmd === 'compat') {
  // ONE controlled login attempt. Learns whether :8800 speaks the V380 login protocol. Says NOTHING about video format.
  if (!b.deviceId) die(`Cannot run compat: ${b.credentialIssue}\n(run npm run bridge:discover to see it, then set V380_DEVICE_ID in agent/.env)`);
  const cred = { deviceId: b.deviceId, username: b.username, password: b.password };
  const fp = credFingerprint(cred), blk = readBlock(b.blockFile, fp);
  if (blk) die(`Skipped: these exact credentials were rejected before (${blk.error}); not retrying until ${new Date(blk.until).toISOString()}. Change the credentials or delete ${b.blockFile}.`);
  console.log(`ONE login attempt to ${v.host}:${v.port} — ${idLine}${b.password ? '' : '\n  (empty password: not known whether this camera accepts it)'}`);
  let verdict, code = 1;
  try {
    await authenticate({ host: v.host, port: v.port, ...cred });
    verdict = 'LOGIN ACCEPTED: the camera speaks the V380 protocol and accepted these credentials.'; code = 0;
  } catch (e) {
    if (e.kind === 'auth') { writeBlock(b.blockFile, fp, Date.now() + 600000, e.message); verdict = `PROTOCOL FAMILY CONFIRMED, login rejected: ${e.message} (code ${e.code}). The camera understood the request; credentials are wrong or missing. Not retrying these credentials for 10 minutes.`; }
    else if (e.kind === 'protocol') verdict = `NOT CONFIRMED: ${e.message}`;
    else verdict = `NOT CONFIRMED (network): ${e.message}`;
  }
  console.log(verdict + '\nNOTE: this only concerns the login protocol. It does NOT prove the camera sends browser-compatible (JPEG) video — only `npm run bridge:probe` can show that.');
  process.exit(code);
} else if (cmd === 'capture') {
  needCreds();
  const { capture } = await import('./capture.js');
  console.log(`Capturing real video packets from ${v.host}:${v.port} — ${idLine}\nOne login attempt; nothing is sent to WATCHTOWER.`);
  try {
    const r = await capture({ host: v.host, port: v.port, cred: { deviceId: b.deviceId, username: b.username, password: b.password }, blockFile: b.blockFile, seconds: Math.min(30, Number(arg('--seconds')) || 8), outDir: arg('--out') || 'v380-capture' });
    console.log('\n' + r.lines.join('\n'));
    process.exit(r.frames ? 0 : 1);
  } catch (e) { console.log(`CAPTURE FAILED (${e.kind || 'error'}): ${e.message}`); process.exit(1); }
} else if (cmd === 'probe') {
  needCreds();
  const br = new V380Bridge({ ...b, host: v.host, port: v.port }, logger);
  console.log(`Logging in to ${v.host}:${v.port} — ${idLine}`);
  const r = await br.verifyOnce(15000);
  if (r.ok) {
    const out = arg('--out') || 'v380-frame.jpg';
    fs.writeFileSync(out, br.getLastJpeg());
    console.log(`VERIFIED: valid JPEG ${r.width}x${r.height}, ${r.bytes} bytes, deviceVersion ${r.deviceVersion}, commVersion ${r.commVersion}. Saved ${out} — open it and confirm it is your camera's picture.`);
  } else console.log(`NOT VERIFIED (${r.kind}): ${r.error}`);
  br.session?.stop();
  process.exit(r.ok ? 0 : 1);
} else {
  needCreds();
  const br = new V380Bridge({ ...b, host: v.host, port: v.port }, logger);
  await br.start();
  console.log(`\nBridge running (${idLine}). Open on this laptop:\n  http://127.0.0.1:${br.cfg.httpPort}/stream?t=${b.token}\n  http://127.0.0.1:${br.cfg.httpPort}/snapshot?t=${b.token}\n  http://127.0.0.1:${br.cfg.httpPort}/health   (no token)\nCtrl+C to stop.`);
  process.on('SIGINT', async () => { await br.stop(); process.exit(0); });
}
