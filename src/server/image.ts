const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_DROP = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME"]);

/**
 * Drop metadata segments and return the image bytes to store.
 * JPEG: APP1–APP15 and COM. PNG: text, time, and EXIF chunks.
 * Other types are rejected so a GPS payload cannot ride along in a format we do not parse.
 */
export function stripImageMetadata(bytes: Uint8Array, type: string): Uint8Array {
  if (type === "image/jpeg") return stripJpeg(bytes);
  if (type === "image/png") return stripPng(bytes);
  throw new Error("Unsupported photo.");
}

function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Unsupported photo.");
  const out: number[] = [0xff, 0xd8];
  let index = 2;
  while (index < bytes.length) {
    if (bytes[index] !== 0xff) throw new Error("Unsupported photo.");
    while (index < bytes.length && bytes[index] === 0xff) index += 1;
    if (index >= bytes.length) break;
    const marker = bytes[index];
    index += 1;
    if (marker === 0xd9) {
      out.push(0xff, 0xd9);
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      out.push(0xff, marker);
      continue;
    }
    if (index + 2 > bytes.length) throw new Error("Unsupported photo.");
    const length = (bytes[index] << 8) | bytes[index + 1];
    if (length < 2 || index + length > bytes.length) throw new Error("Unsupported photo.");
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (marker === 0xda) {
      out.push(0xff, marker);
      for (let cursor = index; cursor < bytes.length; cursor += 1) out.push(bytes[cursor] ?? 0);
      break;
    }
    if (!drop) {
      out.push(0xff, marker);
      for (let cursor = 0; cursor < length; cursor += 1) out.push(bytes[index + cursor] ?? 0);
    }
    index += length;
  }
  return Uint8Array.from(out);
}

function stripPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new Error("Unsupported photo.");
  }
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let index = 8;
  while (index + 12 <= bytes.length) {
    const length = readUint32(bytes, index);
    const type = latin(bytes, index + 4, 4);
    const total = 12 + length;
    if (index + total > bytes.length) throw new Error("Unsupported photo.");
    if (!PNG_DROP.has(type)) parts.push(bytes.slice(index, index + total));
    index += total;
    if (type === "IEND") break;
  }
  return concat(parts);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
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
