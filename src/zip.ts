import { inflateRawSync } from "node:zlib";

/*
 * Minimal ZIP reader (central directory + raw deflate). Provenance: copied from
 * ds-codigos-postales-ine-es/scripts/generate.ts (readZipEntries, extractZipEntry,
 * extractByName). Only zip32 with store/deflate entries; anything else fails loudly.
 */
export type ZipEntry = {
  method: number;
  compressedSize: number;
  localOffset: number;
};

export function readZipEntries(buf: Buffer): Map<string, ZipEntry> {
  const EOCD_SIG = 0x06054b50;
  let eocd = -1;
  const scanEnd = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= scanEnd; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1)
    throw new Error("Not a zip file (no end-of-central-directory)");

  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) {
    throw new Error("zip64 archives are not supported");
  }

  const entries = new Map<string, ZipEntry>();
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error("Corrupt zip: bad central-directory entry signature");
    }
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const extraLength = buf.readUInt16LE(p + 30);
    const commentLength = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    if (compressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error("zip64 entries are not supported");
    }
    const name = buf.toString("utf8", p + 46, p + 46 + nameLength);
    entries.set(name, { method, compressedSize, localOffset });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function extractZipEntry(buf: Buffer, entry: ZipEntry): Buffer {
  const p = entry.localOffset;
  if (buf.readUInt32LE(p) !== 0x04034b50) {
    throw new Error("Corrupt zip: bad local-header signature");
  }
  // The local header repeats the name/extra fields with its own lengths.
  const nameLength = buf.readUInt16LE(p + 26);
  const extraLength = buf.readUInt16LE(p + 28);
  const start = p + 30 + nameLength + extraLength;
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`Unsupported zip compression method ${entry.method}`);
}

export function extractByName(
  buf: Buffer,
  entries: Map<string, ZipEntry>,
  pattern: RegExp,
): Buffer {
  for (const [name, entry] of entries) {
    if (pattern.test(name)) return extractZipEntry(buf, entry);
  }
  throw new Error(`No zip entry matches ${pattern}`);
}
