// Pure-JS fragmented-MP4 remuxer for H.264 (stream copy, no transcoding). Output plays in browsers via MSE and in VLC/ffplay.
import { splitNals, parseSps } from './h264.js';
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (type, ...kids) => { const body = Buffer.concat(kids); return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'ascii'), body]); };
const full = (type, ver, flags, ...kids) => box(type, Buffer.from([ver, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...kids);
const z = (n) => Buffer.alloc(n);
const MATRIX = Buffer.concat([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32));
export const TIMESCALE = 90000;

export function buildInit({ sps, pps, width, height }) {
  const avcC = box('avcC', Buffer.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1]), u16(sps.length), sps, Buffer.from([1]), u16(pps.length), pps);
  const avc1 = box('avc1', z(6), u16(1), z(16), u16(width), u16(height), u32(0x480000), u32(0x480000), z(4), u16(1), z(32), u16(0x18), u16(0xffff), avcC);
  const stbl = box('stbl', full('stsd', 0, 0, u32(1), avc1), full('stts', 0, 0, u32(0)), full('stsc', 0, 0, u32(0)), full('stsz', 0, 0, u32(0), u32(0)), full('stco', 0, 0, u32(0)));
  const minf = box('minf', full('vmhd', 0, 1, z(8)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl);
  const mdia = box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(TIMESCALE), u32(0), u16(0x55c4), u16(0)), full('hdlr', 0, 0, u32(0), Buffer.from('vide'), z(12), Buffer.from('VideoHandler\0')), minf);
  const trak = box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(0), z(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16)), mdia);
  const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(TIMESCALE), u32(0), u32(0x10000), u16(0x100), z(10), MATRIX, z(24), u32(2));
  const mvex = box('mvex', full('trex', 0, 0, u32(1), u32(1), u32(0), u32(0), u32(0)));
  return Buffer.concat([box('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomiso5avc1')), box('moov', mvhd, trak, mvex)]);
}

/** Annex B access unit -> AVCC sample (length-prefixed VCL NALs only; SPS/PPS/AUD/SEI live in the init segment). */
export function toSample(annexB) {
  const nals = splitNals(annexB), vcl = nals.filter((n) => (n[0] & 31) === 1 || (n[0] & 31) === 5);
  return { data: Buffer.concat(vcl.flatMap((n) => [u32(n.length), n])), sync: vcl.some((n) => (n[0] & 31) === 5), sps: nals.find((n) => (n[0] & 31) === 7), pps: nals.find((n) => (n[0] & 31) === 8) };
}

/** samples: [{data, sync, duration}] in decode order. */
export function buildFragment(seq, baseTime, samples) {
  const trun = (off) => full('trun', 0, 0x701, u32(samples.length), u32(off), ...samples.flatMap((s) => [u32(s.duration), u32(s.data.length), u32(s.sync ? 0x02000000 : 0x01010000)]));
  const mk = (off) => box('moof', full('mfhd', 0, 0, u32(seq)), box('traf', full('tfhd', 0, 0x20000, u32(1)), full('tfdt', 1, 0, u32(Math.floor(baseTime / 2 ** 32)), u32(baseTime >>> 0)), trun(off)));
  const moofLen = mk(0).length;
  return Buffer.concat([mk(moofLen + 8), box('mdat', ...samples.map((s) => s.data))]);
}

export { parseSps };
