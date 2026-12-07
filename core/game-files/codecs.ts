/** Small, dependency-free codecs used to turn Source 2 textures into PNG files. */
import zlib from 'node:zlib';

/* ───────── LZ4 block format (compressed mip levels) ───────── */

export function lz4Decompress(src: Uint8Array, outSize: number): Uint8Array {
  const out = new Uint8Array(outSize);
  let s = 0;
  let d = 0;
  while (s < src.length) {
    const token = src[s++];
    let lit = token >> 4;
    if (lit === 15) {
      let b: number;
      do {
        b = src[s++];
        lit += b;
      } while (b === 255);
    }
    out.set(src.subarray(s, s + lit), d);
    s += lit;
    d += lit;
    if (s >= src.length) break;
    const offset = src[s] | (src[s + 1] << 8);
    s += 2;
    let len = token & 15;
    if (len === 15) {
      let b: number;
      do {
        b = src[s++];
        len += b;
      } while (b === 255);
    }
    len += 4;
    let from = d - offset;
    if (from < 0) throw new Error('LZ4: неверное смещение');
    for (let i = 0; i < len; i++) out[d++] = out[from++];
  }
  if (d !== outSize) throw new Error('LZ4: неверный размер данных');
  return out;
}

/* ───────── BC1 / BC3 (DXT1 / DXT5) ───────── */

function color565(c: number, out: number[], i: number) {
  out[i] = (((c >> 11) & 31) * 527 + 23) >> 6;
  out[i + 1] = (((c >> 5) & 63) * 259 + 33) >> 6;
  out[i + 2] = ((c & 31) * 527 + 23) >> 6;
}

function decodeColorBlock(src: Uint8Array, o: number, dst: Uint8Array, x0: number, y0: number, w: number, h: number, opaque4: boolean) {
  const c0 = src[o] | (src[o + 1] << 8);
  const c1 = src[o + 2] | (src[o + 3] << 8);
  const pal = new Array<number>(16).fill(0);
  color565(c0, pal, 0);
  color565(c1, pal, 4);
  pal[3] = pal[7] = 255;
  if (c0 > c1 || opaque4) {
    for (let k = 0; k < 3; k++) {
      pal[8 + k] = (2 * pal[k] + pal[4 + k]) / 3 | 0;
      pal[12 + k] = (pal[k] + 2 * pal[4 + k]) / 3 | 0;
    }
    pal[11] = pal[15] = 255;
  } else {
    for (let k = 0; k < 3; k++) pal[8 + k] = (pal[k] + pal[4 + k]) >> 1;
    pal[11] = 255;
    pal[12] = pal[13] = pal[14] = pal[15] = 0;
  }
  let bits = (src[o + 4] | (src[o + 5] << 8) | (src[o + 6] << 16) | (src[o + 7] << 24)) >>> 0;
  for (let py = 0; py < 4; py++) {
    for (let px = 0; px < 4; px++) {
      const idx = bits & 3;
      bits >>>= 2;
      const x = x0 + px;
      const y = y0 + py;
      if (x >= w || y >= h) continue;
      const p = (y * w + x) * 4;
      dst[p] = pal[idx * 4];
      dst[p + 1] = pal[idx * 4 + 1];
      dst[p + 2] = pal[idx * 4 + 2];
      dst[p + 3] = pal[idx * 4 + 3];
    }
  }
}

function decodeAlphaBlock(src: Uint8Array, o: number, dst: Uint8Array, x0: number, y0: number, w: number, h: number) {
  const a0 = src[o];
  const a1 = src[o + 1];
  const pal = [a0, a1, 0, 0, 0, 0, 0, 0];
  if (a0 > a1) for (let i = 1; i < 7; i++) pal[i + 1] = ((7 - i) * a0 + i * a1) / 7 | 0;
  else {
    for (let i = 1; i < 5; i++) pal[i + 1] = ((5 - i) * a0 + i * a1) / 5 | 0;
    pal[6] = 0;
    pal[7] = 255;
  }
  // 48 bits of 3-bit indices
  let lo = (src[o + 2] | (src[o + 3] << 8) | (src[o + 4] << 16)) >>> 0;
  let hi = (src[o + 5] | (src[o + 6] << 8) | (src[o + 7] << 16)) >>> 0;
  for (let i = 0; i < 16; i++) {
    let idx: number;
    if (i < 8) {
      idx = lo & 7;
      lo >>>= 3;
    } else {
      idx = hi & 7;
      hi >>>= 3;
    }
    const x = x0 + (i & 3);
    const y = y0 + (i >> 2);
    if (x < w && y < h) dst[(y * w + x) * 4 + 3] = pal[idx];
  }
}

export function decodeBC1(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h * 4);
  const bw = Math.ceil(w / 4);
  for (let by = 0; by < Math.ceil(h / 4); by++)
    for (let bx = 0; bx < bw; bx++) decodeColorBlock(src, (by * bw + bx) * 8, dst, bx * 4, by * 4, w, h, false);
  return dst;
}

export function decodeBC3(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h * 4);
  const bw = Math.ceil(w / 4);
  for (let by = 0; by < Math.ceil(h / 4); by++)
    for (let bx = 0; bx < bw; bx++) {
      const o = (by * bw + bx) * 16;
      decodeColorBlock(src, o + 8, dst, bx * 4, by * 4, w, h, true);
      decodeAlphaBlock(src, o, dst, bx * 4, by * 4, w, h);
    }
  return dst;
}

/* ───────── PNG encoder (RGBA8) ───────── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(rgba: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}
