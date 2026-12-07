/**
 * Read-only access to Valve VPK v1/v2 packages (the user's own Dota 2 installation).
 * Only the directory tree is parsed up front; file data is read on demand from the
 * `_dir.vpk` (preload / embedded data) or the numbered `_NNN.vpk` archives.
 */
import fs from 'node:fs';
import path from 'node:path';

const SIGNATURE = 0x55aa1234;
const EMBEDDED = 0x7fff;

export interface VpkEntry {
  crc: number;
  preload: Buffer | null;
  archive: number;
  offset: number;
  length: number;
}

export class VpkPackage {
  readonly entries = new Map<string, VpkEntry>();
  private readonly dataStart: number;
  private readonly base: string;

  /**
   * @param dirFile path to `pak01_dir.vpk`
   * @param keep only index entries whose full path passes this filter (keeps memory small)
   */
  constructor(
    private readonly dirFile: string,
    keep: (fullPath: string) => boolean = () => true,
  ) {
    const buf = fs.readFileSync(dirFile);
    if (buf.readUInt32LE(0) !== SIGNATURE) throw new Error('Не VPK-файл');
    const version = buf.readUInt32LE(4);
    const treeSize = buf.readUInt32LE(8);
    const headerSize = version === 1 ? 12 : version === 2 ? 28 : 0;
    if (!headerSize) throw new Error(`Неизвестная версия VPK: ${version}`);
    this.dataStart = headerSize + treeSize;
    this.base = dirFile.replace(/_dir\.vpk$/i, '');

    let p = headerSize;
    const str = () => {
      const end = buf.indexOf(0, p);
      const s = buf.toString('latin1', p, end);
      p = end + 1;
      return s;
    };
    for (;;) {
      const ext = str();
      if (!ext) break;
      for (;;) {
        const dir = str();
        if (!dir) break;
        for (;;) {
          const name = str();
          if (!name) break;
          const crc = buf.readUInt32LE(p);
          const preloadBytes = buf.readUInt16LE(p + 4);
          const archive = buf.readUInt16LE(p + 6);
          const offset = buf.readUInt32LE(p + 8);
          const length = buf.readUInt32LE(p + 12);
          p += 18; // + 0xFFFF terminator
          const full = `${dir === ' ' ? '' : `${dir}/`}${name}${ext === ' ' ? '' : `.${ext}`}`;
          if (keep(full)) {
            this.entries.set(full, {
              crc,
              preload: preloadBytes ? Buffer.from(buf.subarray(p, p + preloadBytes)) : null,
              archive,
              offset,
              length,
            });
          }
          p += preloadBytes;
        }
      }
    }
  }

  has(file: string): boolean {
    return this.entries.has(file);
  }

  read(file: string): Buffer | null {
    const e = this.entries.get(file);
    if (!e) return null;
    const parts: Buffer[] = [];
    if (e.preload) parts.push(e.preload);
    if (e.length > 0) {
      const archivePath = e.archive === EMBEDDED ? this.dirFile : `${this.base}_${String(e.archive).padStart(3, '0')}.vpk`;
      const start = e.archive === EMBEDDED ? this.dataStart + e.offset : e.offset;
      const fd = fs.openSync(archivePath, 'r');
      try {
        const chunk = Buffer.alloc(e.length);
        fs.readSync(fd, chunk, 0, e.length, start);
        parts.push(chunk);
      } finally {
        fs.closeSync(fd);
      }
    }
    return parts.length === 1 ? parts[0] : Buffer.concat(parts);
  }
}

/** `<Steam library>/steamapps/common/dota 2 beta` → its main game package. */
export function dotaPakPath(dotaRoot: string): string {
  return path.join(dotaRoot, 'game', 'dota', 'pak01_dir.vpk');
}
