// Diagnostic capture of REAL camera video packets. Writes no credentials, tokens or device id.
import fs from 'node:fs';
import path from 'node:path';
import { V380Session } from './v380-protocol.js';
import { credFingerprint, readBlock, writeBlock } from './v380-bridge.js';
import { analyze, verdict, splitNals, parseSps } from './h264.js';
import { buildInit, buildFragment, toSample, TIMESCALE } from './fmp4.js';

export async function capture({ host, port, cred, blockFile, seconds = 8, maxFrames = 300, outDir = 'v380-capture' }) {
  const fp = credFingerprint(cred), blk = blockFile && readBlock(blockFile, fp);
  if (blk) throw new Error(`these exact credentials were rejected before (${blk.error}); not retrying until ${new Date(blk.until).toISOString()}`);
  const s = new V380Session({ host, port, ...cred, firstFrameMs: 3600000, stallMs: 3600000 });
  const frames = [];
  s.on('rawframe', (f) => { if (frames.length < maxFrames) frames.push(f); });
  try { await s.start(); } catch (e) { if (e.kind === 'auth' && blockFile) writeBlock(blockFile, fp, Date.now() + 600000, e.message); throw e; }
  const t0 = Date.now();
  while (Date.now() - t0 < seconds * 1000 && frames.length < maxFrames && !s.closed) await new Promise((r) => setTimeout(r, 100));
  s.stop();
  fs.mkdirSync(outDir, { recursive: true });
  const A = analyze(frames);
  const files = [];
  const put = (n, d) => { fs.writeFileSync(path.join(outDir, n), d); files.push(n); };
  if (frames.length) {
    put('sample.h264', Buffer.concat(frames.map((f) => f.body)));
    put('frames.jsonl', frames.map((f, i) => JSON.stringify({ i, type: f.type, bytes: f.body.length, frags: f.frags, inner: f.inner.toString('hex'), dtMs: f.t - frames[0].t, nals: splitNals(f.body).map((n) => n[0] & 31), head: f.body.subarray(0, 8).toString('hex') })).join('\n') + '\n');
  }
  let mp4 = 'not written (needs SPS+PPS and an IDR frame in the capture)';
  const first = frames.findIndex((f) => toSample(f.body).sync);
  if (first >= 0) {
    const hdr = toSample(frames[first].body);
    if (hdr.sps && hdr.pps) {
      const dur = Math.round(TIMESCALE / (A.arrivalFps || 15)), sp = parseSps(hdr.sps);
      const samples = frames.slice(first).map((f) => ({ ...toSample(f.body), duration: dur })).filter((x) => x.data.length);
      put('sample.mp4', Buffer.concat([buildInit({ sps: hdr.sps, pps: hdr.pps, width: sp.width, height: sp.height }), buildFragment(1, 0, samples)]));
      mp4 = `sample.mp4 written (${samples.length} frames, remuxed without re-encoding; assumed ${(TIMESCALE / dur).toFixed(1)} fps from arrival times)`;
    }
  }
  const lines = [
    `V380 capture — ${new Date().toISOString()}`,
    `session: deviceVersion ${s.info.deviceVersion}, commVersion ${s.info.commVersion}, advertised ${s.info.width}x${s.info.height}`,
    `captured ${frames.length} video frames in ${seconds}s max; fragment types seen: ${JSON.stringify(s.typeCounts)} (0x09=MJPEG 0x00=I 0x01=P 0x1a=audio per reference notes)`,
    `frame types: ${JSON.stringify(A.frameTypes)}; fragments per frame: ${JSON.stringify(A.fragCounts)}; largest fragment payloads: ${A.fragSizes.join(',')}`,
    `NAL counts: ${JSON.stringify(A.nalCounts)}; slice types: ${JSON.stringify(A.sliceTypes)}`,
    `arrival: ${A.arrivalFps} fps, ~${A.kbps} kbit/s`,
    `inner 16-byte header examples: ${A.innerHeaderHex.join(' | ')}`,
    `inner header u32 words: ${JSON.stringify(A.innerWords)}`,
    '', ...(frames.length ? verdict(A) : ['No video frames captured.']), '', `mp4: ${mp4}`,
    `files in ${outDir}: ${files.join(', ')}`,
    'PRIVACY: sample.* contain real pictures from your camera. Do not share them publicly.',
  ];
  put('report.txt', lines.join('\n') + '\n');
  return { lines, A, frames: frames.length };
}
