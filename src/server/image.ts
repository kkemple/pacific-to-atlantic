const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT"]);
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export const UNSUPPORTED_CAMERA_FORMAT =
  "HEIC/WebP not supported yet — on iPhone set Camera > Formats > Most Compatible, or share as JPEG";

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

/**
 * Rebuild a JPEG or PNG from an allowlist so trailers and unknown chunks cannot carry GPS.
 * Anything else is rejected.
 */
export function stripImageMetadata(bytes: Uint8Array, type: string): Uint8Array {
  if (type === "image/jpeg") return stripJpeg(bytes);
  if (type === "image/png") return stripPng(bytes);
  throw new Error("Unsupported photo.");
}

export function isUnsupportedCameraFormat(type: string, name = ""): boolean {
  const normalized = type.toLowerCase();
  const fileName = name.toLowerCase();
  return (
    normalized === "image/webp" ||
    normalized === "image/heic" ||
    normalized === "image/heif" ||
    fileName.endsWith(".webp") ||
    fileName.endsWith(".heic") ||
    fileName.endsWith(".heif")
  );
}

function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Unsupported photo.");
  const out: number[] = [0xff, 0xd8];
  let index = 2;
  let sawSof = false;
  let sawSos = false;
  let sawEoi = false;

  while (index < bytes.length && !sawEoi) {
    if (bytes[index] !== 0xff) throw new Error("Unsupported photo.");
    while (index < bytes.length && bytes[index] === 0xff) index += 1;
    if (index >= bytes.length) throw new Error("Unsupported photo.");
    const marker = bytes[index] ?? 0;
    index += 1;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) throw new Error("Unsupported photo.");
    if (index + 1 >= bytes.length) throw new Error("Unsupported photo.");
    const length = ((bytes[index] ?? 0) << 8) | (bytes[index + 1] ?? 0);
    if (length < 2 || index + length > bytes.length) throw new Error("Unsupported photo.");
    const keep = marker === 0xdb || marker === 0xc4 || marker === 0xdd || marker === 0xda || SOF.has(marker);
    if (marker === 0xda) {
      if (!sawSof) throw new Error("Unsupported photo.");
      sawSos = true;
      out.push(0xff, 0xda);
      for (let cursor = 0; cursor < length; cursor += 1) out.push(bytes[index + cursor] ?? 0);
      index += length;
      const scan = copyEntropy(bytes, index, out);
      index = scan.index;
      if (scan.eoi) sawEoi = true;
      continue;
    }
    if (keep) {
      if (SOF.has(marker)) sawSof = true;
      out.push(0xff, marker);
      for (let cursor = 0; cursor < length; cursor += 1) out.push(bytes[index + cursor] ?? 0);
    }
    index += length;
  }

  if (!sawSof || !sawSos || !sawEoi) throw new Error("Unsupported photo.");
  out.push(0xff, 0xd9);
  return Uint8Array.from(out);
}

function copyEntropy(bytes: Uint8Array, start: number, out: number[]): { index: number; eoi: boolean } {
  let index = start;
  while (index < bytes.length) {
    const byte = bytes[index] ?? 0;
    if (byte !== 0xff) {
      out.push(byte);
      index += 1;
      continue;
    }
    let next = index + 1;
    while (next < bytes.length && bytes[next] === 0xff) next += 1;
    if (next >= bytes.length) throw new Error("Unsupported photo.");
    const marker = bytes[next] ?? 0;
    if (marker === 0x00) {
      out.push(0xff, 0x00);
      index = next + 1;
      continue;
    }
    if (marker >= 0xd0 && marker <= 0xd7) {
      out.push(0xff, marker);
      index = next + 1;
      continue;
    }
    if (marker === 0xd9) return { index: next + 1, eoi: true };
    return { index: next - 1, eoi: false };
  }
  throw new Error("Unsupported photo.");
}

function stripPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new Error("Unsupported photo.");
  }
  const parts: Uint8Array[] = [Uint8Array.from(PNG_SIGNATURE)];
  let index = 8;
  let sawIhdr = false;
  let sawIdat = false;
  let sawIend = false;
  while (index + 12 <= bytes.length && !sawIend) {
    const length = readUint32(bytes, index);
    const total = 12 + length;
    if (index + total > bytes.length) throw new Error("Unsupported photo.");
    const type = latin(bytes, index + 4, 4);
    const body = bytes.slice(index + 4, index + 8 + length);
    const stored = readUint32(bytes, index + 8 + length);
    if (crc32(body) !== stored) throw new Error("Unsupported photo.");
    if (PNG_KEEP.has(type)) {
      if (type === "IHDR") sawIhdr = true;
      if (type === "IDAT") sawIdat = true;
      if (type === "IEND") sawIend = true;
      parts.push(bytes.slice(index, index + total));
    }
    index += total;
  }
  if (!sawIhdr || !sawIdat || !sawIend) throw new Error("Unsupported photo.");
  return concat(parts);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function latin(bytes: Uint8Array, offset: number, length: number): string {
  let text = "";
  for (let index = 0; index < length; index += 1) text += String.fromCharCode(bytes[offset + index] ?? 0);
  return text;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
