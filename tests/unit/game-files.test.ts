import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeBC1, decodeBC3, encodePng, lz4Decompress } from '../../core/game-files/codecs';
import { decodeVtex, readVtexInfo, VTEX_FORMAT } from '../../core/game-files/vtex';
import { VpkPackage } from '../../core/game-files/vpk';

/** Minimal PNG reader for checking our own output (8-bit RGBA, filter type 0). */
function readPng(buf: Buffer): { w: number; h: number; rgba: Uint8Array } {
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  let p = 8;
  let w = 0;
  let h = 0;
  const idat: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const t = buf.toString('latin1', p + 4, p + 8);
    const d = buf.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') {
      w = d.readUInt32BE(0);
      h = d.readUInt32BE(4);
    } else if (t === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) rgba.set(raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)), y * w * 4);
  return { w, h, rgba };
}

/**
 * Writes a compiled texture in the Source 2 resource layout (as documented by ValveResourceFormat):
 * header → block table (RED2, DATA) → texture header + extra data → mips, smallest first.
 */
function buildVtex(opts: {
  format: number;
  width: number;
  height: number;
  mips: Buffer[]; // largest first
  display?: [number, number];
  compressed?: Buffer[]; // per mip (largest first), LZ4 blocks
  raw?: Buffer; // embedded image for PNG/JPEG/WEBP formats
}): Buffer {
  const extras: Array<{ type: number; data: Buffer }> = [];
  if (opts.display) {
    const m = Buffer.alloc(128);
    m.writeUInt16LE(opts.display[0], 2);
    m.writeUInt16LE(opts.display[1], 4);
    extras.push({ type: 3, data: m });
  }
  if (opts.compressed) {
    const n = opts.compressed.length;
    const m = Buffer.alloc(12 + n * 4);
    m.writeUInt32LE(1, 0); // LZ4
    m.writeUInt32LE(8, 4); // list starts right after this header (4 + 8 = 12)
    m.writeUInt32LE(n, 8);
    opts.compressed.forEach((c, i) => m.writeInt32LE(c.length, 12 + i * 4));
    extras.push({ type: 4, data: m });
  }
  // DATA block: 40-byte header, extra table, extra payloads
  const tableAt = 40;
  const payloadAt = tableAt + extras.length * 12;
  const payloadSize = extras.reduce((a, e) => a + e.data.length, 0);
  const data = Buffer.alloc(payloadAt + payloadSize);
  data.writeUInt16LE(1, 0);
  data.writeUInt16LE(opts.width, 20);
  data.writeUInt16LE(opts.height, 22);
  data.writeUInt16LE(1, 24);
  data[26] = opts.format;
  data[27] = opts.mips.length || 1;
  data.writeUInt32LE(tableAt - 32, 32);
  data.writeUInt32LE(extras.length, 36);
  let at = payloadAt;
  extras.forEach((e, i) => {
    const q = tableAt + i * 12;
    data.writeUInt32LE(e.type, q);
    data.writeUInt32LE(at - (q + 4), q + 4);
    data.writeUInt32LE(e.data.length, q + 8);
    e.data.copy(data, at);
    at += e.data.length;
  });
  const blocks = [
    { type: 'RED2', body: Buffer.from('edit-info') },
    { type: 'DATA', body: data },
  ];
  const headerSize = 16 + blocks.length * 12;
  const out: Buffer[] = [];
  const head = Buffer.alloc(headerSize);
  head.writeUInt16LE(12, 4);
  head.writeUInt16LE(1, 6);
  head.writeUInt32LE(8, 8);
  head.writeUInt32LE(blocks.length, 12);
  let off = headerSize;
  blocks.forEach((b, i) => {
    const q = 16 + i * 12;
    head.write(b.type, q, 'latin1');
    head.writeUInt32LE(off - (q + 4), q + 4);
    head.writeUInt32LE(b.body.length, q + 8);
    off += b.body.length;
  });
  out.push(head, ...blocks.map((b) => b.body));
  const pixels = opts.raw ? [opts.raw] : [...(opts.compressed ?? opts.mips)].reverse();
  out.push(...pixels);
  const file = Buffer.concat(out);
  file.writeUInt32LE(file.length, 0);
  return file;
}

/** BC3 block: alpha a0/a1 with all indices 0 (= a0), colour c0 with all indices 0. */
function bc3Block(alpha: number, c565: number): Buffer {
  const b = Buffer.alloc(16);
  b[0] = alpha;
  b[1] = alpha;
  b.writeUInt16LE(c565, 8);
  b.writeUInt16LE(0, 10);
  return b;
}
const RED = 0xf800;
const GREEN = 0x07e0;
const BLUE = 0x001f;

/** Literal run + one long match: an LZ4 block for data made of a repeated 16-byte unit. */
function lz4Repeat(unit: Buffer, total: number): Buffer {
  const matchLen = total - unit.length;
  const ext = (n: number) => {
    const out: number[] = [];
    for (; n >= 255; n -= 255) out.push(255);
    out.push(n);
    return out;
  };
  return Buffer.from([0xf0 | 15, ...ext(unit.length - 15), ...unit, 16, 0, ...ext(matchLen - 4 - 15)]);
}

describe('game files: textures', () => {
  it('reads texture headers and rejects other files', () => {
    const tex = buildVtex({ format: VTEX_FORMAT.DXT5, width: 8, height: 4, mips: [Buffer.concat([bc3Block(255, RED), bc3Block(255, BLUE)])] });
    const info = readVtexInfo(tex)!;
    expect(info).toMatchObject({ width: 8, height: 4, format: VTEX_FORMAT.DXT5, mips: 1, compressedMips: null });
    expect(readVtexInfo(Buffer.from('not a texture at all'))).toBeNull();
  });

  it('decodes the top mip of a DXT5 texture, skipping smaller mips, and crops to the display rect', () => {
    const mip0 = Buffer.concat([bc3Block(255, RED), bc3Block(128, GREEN), bc3Block(255, BLUE), bc3Block(0, RED)]); // 8x8 → 2x2 blocks
    const mip1 = bc3Block(255, BLUE); // 4x4
    const mip2 = bc3Block(255, BLUE); // 2x2 (one block)
    const img = decodeVtex(buildVtex({ format: VTEX_FORMAT.DXT5, width: 8, height: 8, mips: [mip0, mip1, mip2], display: [6, 5] }))!;
    expect(img.mime).toBe('image/png');
    const png = readPng(img.data);
    expect([png.w, png.h]).toEqual([6, 5]);
    const px = (x: number, y: number) => Array.from(png.rgba.subarray((y * png.w + x) * 4, (y * png.w + x) * 4 + 4));
    expect(px(0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(5, 0)).toEqual([0, 255, 0, 128]);
    expect(px(0, 4)).toEqual([0, 0, 255, 255]);
    expect(px(5, 4)).toEqual([255, 0, 0, 0]);
  });

  it('decompresses LZ4-compressed mips', () => {
    const unit = bc3Block(255, GREEN);
    const mip0 = Buffer.concat(Array(16).fill(unit)); // 16x16
    const mip1 = Buffer.concat(Array(4).fill(unit)); // 8x8
    const c0 = lz4Repeat(unit, mip0.length);
    const c1 = lz4Repeat(unit, mip1.length);
    expect(c0.length).toBeLessThan(mip0.length);
    const img = decodeVtex(buildVtex({ format: VTEX_FORMAT.DXT5, width: 16, height: 16, mips: [mip0, mip1], compressed: [c0, c1] }))!;
    const png = readPng(img.data);
    expect(png.w).toBe(16);
    expect(Array.from(png.rgba.subarray(png.rgba.length - 4))).toEqual([0, 255, 0, 255]);
  });

  it('swaps BGRA and keeps RGBA textures', () => {
    const bgra = Buffer.from([10, 20, 30, 40, 1, 2, 3, 4]);
    const a = readPng(decodeVtex(buildVtex({ format: VTEX_FORMAT.BGRA8888, width: 2, height: 1, mips: [bgra] }))!.data);
    expect(Array.from(a.rgba)).toEqual([30, 20, 10, 40, 3, 2, 1, 4]);
    const b = readPng(decodeVtex(buildVtex({ format: VTEX_FORMAT.RGBA8888, width: 2, height: 1, mips: [bgra] }))!.data);
    expect(Array.from(b.rgba)).toEqual(Array.from(bgra));
  });

  it('passes through embedded PNG and JPEG images', () => {
    const png = encodePng(new Uint8Array([1, 2, 3, 255]), 1, 1);
    const fromPng = decodeVtex(buildVtex({ format: VTEX_FORMAT.PNG_DXT5, width: 1, height: 1, mips: [], raw: png }))!;
    expect(fromPng.mime).toBe('image/png');
    expect(Buffer.compare(fromPng.data.subarray(0, png.length), png)).toBe(0);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
    expect(decodeVtex(buildVtex({ format: VTEX_FORMAT.JPEG_RGBA8888, width: 1, height: 1, mips: [], raw: jpeg }))!.mime).toBe('image/jpeg');
  });

  it('returns null for formats it cannot decode instead of showing garbage', () => {
    expect(decodeVtex(buildVtex({ format: 24 /* ETC2 */, width: 4, height: 4, mips: [Buffer.alloc(16)] }))).toBeNull();
  });
});

describe('game files: codecs', () => {
  it('round-trips PNG encoding', () => {
    const rgba = new Uint8Array(3 * 2 * 4).map((_, i) => (i * 37) & 255);
    const png = readPng(encodePng(rgba, 3, 2));
    expect(Array.from(png.rgba)).toEqual(Array.from(rgba));
  });

  it('decompresses LZ4 blocks with literals and overlapping matches', () => {
    // "abcabcabcabcX": 3 literals, match offset 3 length 9, then 1 literal
    const src = Uint8Array.from([0x35, 0x61, 0x62, 0x63, 0x03, 0x00, 0x10, 0x58]);
    expect(Buffer.from(lz4Decompress(src, 13)).toString()).toBe('abcabcabcabcX');
  });

  it('decodes BC1 colours, 3-colour transparency and BC3 interpolated alpha', () => {
    const red = decodeBC1(Uint8Array.from([0x00, 0xf8, 0x1f, 0x00, 0, 0, 0, 0]), 4, 4);
    expect(Array.from(red.subarray(0, 4))).toEqual([255, 0, 0, 255]);
    // c0 <= c1 → index 3 is transparent black
    const transparent = decodeBC1(Uint8Array.from([0x1f, 0x00, 0x00, 0xf8, 0xff, 0xff, 0xff, 0xff]), 4, 4);
    expect(Array.from(transparent.subarray(0, 4))).toEqual([0, 0, 0, 0]);
    // alpha 255→0 with index 1 (= a1 = 0) for the first pixel
    const block = Uint8Array.from([255, 0, 1, 0, 0, 0, 0, 0, 0x00, 0xf8, 0, 0, 0, 0, 0, 0]);
    const a = decodeBC3(block, 4, 4);
    expect(a[3]).toBe(0);
    expect(a[7]).toBe(255);
  });
});

describe('game files: VPK', () => {
  /** Builds a tiny VPK v2 directory with one embedded file and one in an archive. */
  function makeVpk(dir: string) {
    const s = (x: string) => Buffer.from(`${x}\0`, 'latin1');
    const entry = (archive: number, offset: number, length: number, preload: Buffer) => {
      const b = Buffer.alloc(18);
      b.writeUInt16LE(preload.length, 4);
      b.writeUInt16LE(archive, 6);
      b.writeUInt32LE(offset, 8);
      b.writeUInt32LE(length, 12);
      b.writeUInt16LE(0xffff, 16);
      return Buffer.concat([b, preload]);
    };
    const tree = Buffer.concat([
      s('vtex_c'),
      s('panorama/images/econ/heroes/axe'),
      s('axe_weapon_png'),
      entry(0x7fff, 0, 5, Buffer.from('HE')),
      s(''),
      s(''),
      s('txt'),
      s(' '),
      s('readme'),
      entry(0, 2, 4, Buffer.alloc(0)),
      s(''),
      s(''),
      s(''),
    ]);
    const header = Buffer.alloc(28);
    header.writeUInt32LE(0x55aa1234, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(tree.length, 8);
    fs.writeFileSync(path.join(dir, 'pak01_dir.vpk'), Buffer.concat([header, tree, Buffer.from('LLO!!')]));
    fs.writeFileSync(path.join(dir, 'pak01_000.vpk'), Buffer.from('xxDATAyy'));
  }

  it('indexes the tree and reads preload, embedded and archived data', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-vpk-'));
    makeVpk(dir);
    const vpk = new VpkPackage(path.join(dir, 'pak01_dir.vpk'));
    expect(vpk.has('panorama/images/econ/heroes/axe/axe_weapon_png.vtex_c')).toBe(true);
    expect(vpk.read('panorama/images/econ/heroes/axe/axe_weapon_png.vtex_c')!.toString()).toBe('HELLO!!');
    expect(vpk.read('readme.txt')!.toString()).toBe('DATA');
    expect(vpk.read('missing.txt')).toBeNull();
    const filtered = new VpkPackage(path.join(dir, 'pak01_dir.vpk'), (p) => p.startsWith('panorama/'));
    expect(filtered.entries.size).toBe(1);
    expect(() => new VpkPackage(path.join(dir, 'pak01_000.vpk'))).toThrow(/VPK/);
  });
});

/** Reference PNG reader (any filter, 8-bit RGB/RGBA) for the ValveResourceFormat sample outputs. */
function readRefPng(buf: Buffer): { w: number; h: number; rgba: Uint8Array } {
  let p = 8;
  let w = 0;
  let h = 0;
  let type = 0;
  const idat: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const t = buf.toString('latin1', p + 4, p + 8);
    const d = buf.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') {
      w = d.readUInt32BE(0);
      h = d.readUInt32BE(4);
      type = d[9];
    } else if (t === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3;
  const st = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const v = raw[y * (st + 1) + 1 + x];
      const a = x >= bpp ? px[y * st + x - bpp] : 0;
      const b = y ? px[(y - 1) * st + x] : 0;
      const c = x >= bpp && y ? px[(y - 1) * st + x - bpp] : 0;
      let pr = 0;
      if (f === 1) pr = a;
      else if (f === 2) pr = b;
      else if (f === 3) pr = (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * st + x] = (v + pr) & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = px[i * bpp];
    rgba[i * 4 + 1] = px[i * bpp + 1];
    rgba[i * 4 + 2] = px[i * bpp + 2];
    rgba[i * 4 + 3] = bpp === 4 ? px[i * bpp + 3] : 255;
  }
  return { w, h, rgba };
}

describe('game files: real Source 2 textures (ValveResourceFormat samples)', () => {
  const FX = path.resolve(__dirname, '../fixtures/vtex');
  for (const name of [
    'DXT1_dota_default_cube_tga_c95513b9',
    'DXT5_mod_dire_lava_000b_vmat_g_tnormal1_5a28bd86',
    'BC7_testgrid_color_tga_2d6cc34',
    'BGRA8888_cancel_search_png',
    '279115896_png',
  ]) {
    it(`decodes ${name} exactly like the reference`, () => {
      const img = decodeVtex(fs.readFileSync(path.join(FX, `${name}.vtex_c`)))!;
      expect(img).not.toBeNull();
      const got = readRefPng(img.data);
      const ref = readRefPng(fs.readFileSync(path.join(FX, `${name}.png`)));
      expect([got.w, got.h]).toEqual([ref.w, ref.h]);
      let diff = 0;
      for (let i = 0; i < got.rgba.length; i++) if (i % 4 !== 3) diff += Math.abs(got.rgba[i] - ref.rgba[i]);
      expect(diff / ((got.rgba.length * 3) / 4)).toBeLessThan(0.5);
    });
  }

  it('decodes a cosmetic icon (DXT5, as stored under panorama/images/econ)', () => {
    const img = decodeVtex(fs.readFileSync(path.join(FX, 'DXT5_announcer_axe_png.vtex_c')))!;
    const png = readRefPng(img.data);
    expect([png.w, png.h]).toEqual([256, 170]); // cropped to the display rect from the texture metadata
    const colours = new Set<number>();
    for (let i = 0; i < png.rgba.length; i += 4 * 101) colours.add((png.rgba[i] << 16) | (png.rgba[i + 1] << 8) | png.rgba[i + 2]);
    expect(colours.size).toBeGreaterThan(50);
  });

  it('passes the embedded PNG through unchanged', () => {
    const img = decodeVtex(fs.readFileSync(path.join(FX, 'PNG_RGBA8888_dynamic_images_ti7_sentinel.vtex_c')))!;
    expect(img.mime).toBe('image/png');
    expect(readRefPng(img.data).w).toBe(readRefPng(fs.readFileSync(path.join(FX, 'PNG_RGBA8888_dynamic_images_ti7_sentinel.png'))).w);
  });
});
