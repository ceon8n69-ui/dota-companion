/**
 * Source 2 compiled texture (`.vtex_c`) → displayable image. Layout follows ValveResourceFormat
 * (MIT): resource header → blocks → DATA (texture header) → pixel data after the DATA block,
 * smallest mip first, optionally LZ4-compressed per mip.
 */
import { decodeImage } from 'dds-ktx-parser';
import { decodeBC1, decodeBC3, encodePng, lz4Decompress } from './codecs';

export const VTEX_FORMAT = {
  DXT1: 1,
  DXT5: 2,
  BC7: 20,
  RGBA8888: 4,
  JPEG_RGBA8888: 15,
  PNG_RGBA8888: 16,
  JPEG_DXT5: 17,
  PNG_DXT5: 18,
  BGRA8888: 28,
  WEBP_RGBA8888: 29,
  WEBP_DXT5: 30,
} as const;

export interface VtexInfo {
  width: number;
  height: number;
  format: number;
  mips: number;
  displayWidth: number | null;
  displayHeight: number | null;
  dataOffset: number;
  compressedMips: number[] | null;
}

export interface DecodedImage {
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  data: Buffer;
  width: number;
  height: number;
}

export function readVtexInfo(buf: Buffer): VtexInfo | null {
  if (buf.length < 16 || buf.readUInt16LE(4) !== 12) return null;
  if (buf.readUInt16LE(6) === 0) return null; // legacy pre-2016 textures are not used by panorama icons
  const blocksAt = 8 + buf.readUInt32LE(8);
  const count = buf.readUInt32LE(12);
  let data: { offset: number; size: number } | null = null;
  for (let i = 0; i < count; i++) {
    const q = blocksAt + i * 12;
    if (buf.toString('latin1', q, q + 4) === 'DATA') data = { offset: q + 4 + buf.readUInt32LE(q + 4), size: buf.readUInt32LE(q + 8) };
  }
  if (!data) return null;
  const o = data.offset;
  if (buf.readUInt16LE(o) !== 1) return null;
  const info: VtexInfo = {
    width: buf.readUInt16LE(o + 20),
    height: buf.readUInt16LE(o + 22),
    format: buf[o + 26],
    mips: buf[o + 27],
    displayWidth: null,
    displayHeight: null,
    dataOffset: data.offset + data.size,
    compressedMips: null,
  };
  const extraAt = o + 32 + buf.readUInt32LE(o + 32);
  const extraCount = buf.readUInt32LE(o + 36);
  for (let i = 0; i < extraCount; i++) {
    const e = extraAt + i * 12;
    const type = buf.readUInt32LE(e);
    const at = e + 4 + buf.readUInt32LE(e + 4);
    if (type === 3) {
      const dw = buf.readUInt16LE(at + 2);
      const dh = buf.readUInt16LE(at + 4);
      if (dw > 0 && dh > 0 && dw <= info.width && dh <= info.height) {
        info.displayWidth = dw;
        info.displayHeight = dh;
      }
    } else if (type === 4) {
      const method = buf.readUInt32LE(at);
      const list = at + 4 + buf.readUInt32LE(at + 4);
      const n = buf.readUInt32LE(at + 8);
      if (method === 1) info.compressedMips = Array.from({ length: n }, (_, k) => buf.readInt32LE(list + k * 4));
      else if (method !== 0) info.compressedMips = [-1]; // zstd: not supported
    }
  }
  return info;
}

const BLOCK = (f: number) => (f === VTEX_FORMAT.DXT1 ? 8 : f === VTEX_FORMAT.DXT5 || f === VTEX_FORMAT.BC7 ? 16 : 0);

function mipSize(info: VtexInfo, level: number): number {
  const w = Math.max(1, info.width >> level);
  const h = Math.max(1, info.height >> level);
  const block = BLOCK(info.format);
  if (block) return Math.ceil(w / 4) * Math.ceil(h / 4) * block;
  return w * h * 4;
}

function findSignature(buf: Buffer, from: number): { mime: DecodedImage['mime']; start: number } | null {
  const png = buf.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]), from);
  if (png >= 0) return { mime: 'image/png', start: png };
  const jpg = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]), from);
  if (jpg >= 0) return { mime: 'image/jpeg', start: jpg };
  const webp = buf.indexOf(Buffer.from('RIFF', 'latin1'), from);
  if (webp >= 0 && buf.toString('latin1', webp + 8, webp + 12) === 'WEBP') return { mime: 'image/webp', start: webp };
  return null;
}

function crop(rgba: Uint8Array, w: number, cw: number, ch: number): Uint8Array {
  if (cw === w) return rgba.subarray(0, cw * ch * 4);
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(rgba.subarray(y * w * 4, (y * w + cw) * 4), y * cw * 4);
  return out;
}

/** Returns the top mip level as PNG (or the embedded PNG/JPEG/WebP), or null for unsupported textures. */
export function decodeVtex(buf: Buffer): DecodedImage | null {
  const info = readVtexInfo(buf);
  if (!info) return null;
  const f = info.format;
  const raw = [VTEX_FORMAT.PNG_DXT5, VTEX_FORMAT.PNG_RGBA8888, VTEX_FORMAT.JPEG_DXT5, VTEX_FORMAT.JPEG_RGBA8888, VTEX_FORMAT.WEBP_DXT5, VTEX_FORMAT.WEBP_RGBA8888] as number[];
  if (raw.includes(f)) {
    const sig = findSignature(buf, info.dataOffset);
    if (!sig) return null;
    return { mime: sig.mime, data: buf.subarray(sig.start), width: info.width, height: info.height };
  }
  if (![VTEX_FORMAT.DXT1, VTEX_FORMAT.DXT5, VTEX_FORMAT.BC7, VTEX_FORMAT.RGBA8888, VTEX_FORMAT.BGRA8888].includes(f as 1)) return null;
  if (info.compressedMips?.[0] === -1) return null;

  let p = info.dataOffset;
  for (let level = info.mips - 1; level > 0; level--) {
    const size = mipSize(info, level);
    const c = info.compressedMips?.[level];
    p += c !== undefined && c < size ? c : size;
  }
  const size = mipSize(info, 0);
  const c = info.compressedMips?.[0];
  let pixels: Uint8Array;
  if (c !== undefined && c < size) pixels = lz4Decompress(buf.subarray(p, p + c), size);
  else {
    if (p + size > buf.length) return null;
    pixels = buf.subarray(p, p + size);
  }

  const { width: w, height: h } = info;
  let rgba: Uint8Array;
  if (f === VTEX_FORMAT.DXT1) rgba = decodeBC1(pixels, w, h);
  else if (f === VTEX_FORMAT.DXT5) rgba = decodeBC3(pixels, w, h);
  else if (f === VTEX_FORMAT.BC7)
    rgba = decodeImage(pixels, 'BC7', { offset: 0, length: pixels.length, shape: { width: w, height: h }, level: 0, face: 0, arrayIndex: 0, depth: 1, rowPitch: Math.ceil(w / 4) * 16 });
  else if (f === VTEX_FORMAT.RGBA8888) rgba = new Uint8Array(pixels);
  else {
    rgba = new Uint8Array(pixels);
    for (let i = 0; i < rgba.length; i += 4) {
      const b = rgba[i];
      rgba[i] = rgba[i + 2];
      rgba[i + 2] = b;
    }
  }
  const cw = info.displayWidth ?? w;
  const ch = info.displayHeight ?? h;
  return { mime: 'image/png', data: encodePng(crop(rgba, w, cw, ch), cw, ch), width: cw, height: ch };
}
