// Minimal H.264 Annex B inspection (no dependencies). Used for diagnostics and fMP4 remuxing — never decodes video.
export const NAL_NAMES = { 1: 'non-IDR slice', 2: 'slice A', 5: 'IDR slice', 6: 'SEI', 7: 'SPS', 8: 'PPS', 9: 'AUD', 10: 'end seq', 11: 'end stream', 12: 'filler' };

export function splitNals(b) {
  const out = [], n = b.length;
  let start = -1;
  const push = (s, e) => { while (e > s && b[e - 1] === 0) e--; if (e > s) out.push(b.subarray(s, e)); };
  for (let i = 0; i + 2 < n; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) { if (start >= 0) push(start, i); start = i + 3; i += 2; }
  }
  if (start >= 0) push(start, n);
  return out;
}

const unescape = (b) => { const o = []; for (let i = 0; i < b.length; i++) { if (i >= 2 && b[i] === 3 && b[i - 1] === 0 && b[i - 2] === 0) continue; o.push(b[i]); } return Buffer.from(o); };
class Bits {
  constructor(b) { this.b = b; this.p = 0; }
  u(n) { let v = 0; for (let i = 0; i < n; i++, this.p++) v = v * 2 + (((this.b[this.p >> 3] ?? 0) >> (7 - (this.p & 7))) & 1); return v; }
  ue() { let z = 0; while (this.u(1) === 0 && z < 32) z++; return z ? 2 ** z - 1 + this.u(z) : 0; }
  se() { const k = this.ue(); return k & 1 ? (k + 1) / 2 : -k / 2; }
}
const hex2 = (n) => n.toString(16).padStart(2, '0');

export function parseSps(nal) {
  const r = new Bits(unescape(nal.subarray(1)));
  const profile = r.u(8), cons = r.u(8), level = r.u(8); r.ue();
  let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
    chroma = r.ue(); if (chroma === 3) r.u(1); r.ue(); r.ue(); r.u(1);
    if (r.u(1)) for (let i = 0; i < (chroma !== 3 ? 8 : 12); i++) if (r.u(1)) { let last = 8, next = 8; for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + r.se() + 256) % 256; if (next) last = next; } }
  }
  r.ue(); const poc = r.ue();
  if (poc === 0) r.ue(); else if (poc === 1) { r.u(1); r.se(); r.se(); const k = r.ue(); for (let i = 0; i < k; i++) r.se(); }
  r.ue(); r.u(1);
  const wMb = r.ue() + 1, hMap = r.ue() + 1, fmo = r.u(1);
  if (!fmo) r.u(1);
  r.u(1);
  let c = [0, 0, 0, 0]; if (r.u(1)) c = [r.ue(), r.ue(), r.ue(), r.ue()];
  const cx = chroma === 0 || chroma === 3 ? 1 : 2, cy = (chroma === 1 ? 2 : 1) * (2 - fmo);
  return { profile, constraint: cons, level, width: wMb * 16 - cx * (c[0] + c[1]), height: (2 - fmo) * hMap * 16 - cy * (c[2] + c[3]), codec: `avc1.${hex2(profile)}${hex2(cons)}${hex2(level)}` };
}

/** first_mb_in_slice and slice_type of a VCL NAL (for access-unit boundary detection). */
export function sliceInfo(nal) {
  const r = new Bits(unescape(nal.subarray(1, 12)));
  const firstMb = r.ue(), type = r.ue() % 5;
  return { firstMb, sliceType: ['P', 'B', 'I', 'SP', 'SI'][type] };
}

/** Analyses captured camera frames: [{type, inner(16B), body, frags:[len], t(ms)}]. Observations only — no assumptions. */
export function analyze(frames) {
  const A = { frames: frames.length, startCode4: 0, startCode3: 0, noStartCode: 0, nalCounts: {}, sps: null, pps: 0, idrFrames: [], framesWithSps: 0, perFrameVcl: {}, multiAu: 0, emptyAu: 0, sliceTypes: {}, fragCounts: {}, fragSizes: new Set(), frameTypes: {}, bytes: 0 };
  frames.forEach((f, i) => {
    const b = f.body; A.bytes += b.length;
    if (b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 1) A.startCode4++; else if (b[0] === 0 && b[1] === 0 && b[2] === 1) A.startCode3++; else A.noStartCode++;
    A.frameTypes[`0x${f.type.toString(16)}`] = (A.frameTypes[`0x${f.type.toString(16)}`] || 0) + 1;
    A.fragCounts[f.frags.length] = (A.fragCounts[f.frags.length] || 0) + 1; f.frags.forEach((l) => A.fragSizes.add(l));
    let vcl = 0, firstMb0 = 0, idr = false, hasSps = false;
    for (const n of splitNals(b)) {
      const t = n[0] & 31, name = `${t}${NAL_NAMES[t] ? ' ' + NAL_NAMES[t] : ''}`;
      A.nalCounts[name] = (A.nalCounts[name] || 0) + 1;
      if (n[0] & 0x80) A.badNal = (A.badNal || 0) + 1; // forbidden_zero_bit set => wrong framing or decryption
      if (t === 7) { hasSps = true; if (!A.sps) { try { A.sps = parseSps(n); } catch { A.sps = { error: 'SPS parse failed' }; } } }
      if (t === 8) A.pps++;
      if (t === 1 || t === 5) { vcl++; try { const s = sliceInfo(n); if (s.firstMb === 0) firstMb0++; A.sliceTypes[s.sliceType] = (A.sliceTypes[s.sliceType] || 0) + 1; } catch {} if (t === 5) idr = true; }
    }
    if (hasSps) A.framesWithSps++;
    if (idr) A.idrFrames.push(i);
    A.perFrameVcl[vcl] = (A.perFrameVcl[vcl] || 0) + 1;
    if (firstMb0 > 1) A.multiAu++; if (!vcl) A.emptyAu++;
  });
  const words = [0, 1, 2, 3].map((k) => frames.map((f) => f.inner.readUInt32LE(k * 4)));
  A.innerWords = words.map((w, k) => {
    const d = w.slice(1).map((v, i) => v - w[i]);
    return { word: k, first: w.slice(0, 4), constant: new Set(w).size === 1, monotonic: d.every((x) => x >= 0), meanDelta: d.length ? +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2) : 0 };
  });
  A.innerHeaderHex = frames.slice(0, 3).map((f) => f.inner.toString('hex'));
  const span = frames.length > 1 ? (frames.at(-1).t - frames[0].t) / 1000 : 0;
  A.arrivalFps = span ? +((frames.length - 1) / span).toFixed(2) : null;
  A.kbps = span ? Math.round((A.bytes * 8) / span / 1000) : null;
  A.idrInterval = A.idrFrames.length > 1 ? A.idrFrames[1] - A.idrFrames[0] : null;
  A.fragSizes = [...A.fragSizes].sort((a, b) => b - a).slice(0, 4);
  return A;
}

export function verdict(A) {
  const L = [];
  const annexB = A.startCode4 + A.startCode3 === A.frames;
  L.push(annexB ? 'Framing: every captured frame starts with an Annex B start code (raw H.264 elementary stream per frame).' : `Framing: ${A.noStartCode} of ${A.frames} frames do NOT start with a start code — not plain Annex B (or decryption differs for those frames).`);
  if (A.badNal) L.push(`WARNING: ${A.badNal} NAL headers have forbidden_zero_bit=1 — framing/decryption looks wrong.`);
  L.push(A.sps && !A.sps.error ? `SPS: ${A.sps.codec} ${A.sps.width}x${A.sps.height} (profile ${A.sps.profile}, level ${A.sps.level}); PPS seen ${A.pps}x; SPS repeated in ${A.framesWithSps}/${A.frames} frames, IDR frames at ${A.idrFrames.join(',') || 'none'}.` : 'SPS: NOT found in the capture (capture longer than one GOP; a decoder needs SPS+PPS before the first IDR).');
  L.push(A.multiAu ? `Access units: ${A.multiAu} frames contain more than one picture — frames are not 1:1 with access units.` : `Access units: each frame holds ${Object.keys(A.perFrameVcl).join('/')} slice NAL(s) with at most one picture start — frames look 1:1 with access units.`);
  L.push(A.idrFrames.some((i) => i >= 0) ? `First IDR at frame ${A.idrFrames[0]}; interval ${A.idrInterval ?? 'n/a'} frames.` : 'No IDR frame captured.');
  L.push('Remember: structure checks cannot prove the picture decodes. Play sample.h264 / sample.mp4 and look at it.');
  return L;
}
