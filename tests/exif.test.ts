import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { addLog, releasedPhoto } from "../src/server/data";
import { stripImageMetadata, UNSUPPORTED_CAMERA_FORMAT } from "../src/server/image";
import { dispatchAdmin } from "../src/server/handlers";
import { login, withStores } from "./helpers";

beforeEach(() => {
  process.env.PTA_STORE = "memory";
  process.env.ADMIN_PASSWORD = "correct-horse-battery";
  process.env.SESSION_SECRET = "session-secret-for-tests";
});

describe("photo metadata", () => {
  test("a jpeg trailer after EOI is not served", async () => {
    const fixture = concat(baseJpeg(), utf8("Exif\0\0GPSLatitude <?xpacket begin XMP GPS"));
    await assertServedClean(fixture, "image/jpeg");
  });

  test("an MPF secondary image after EOI is not served", async () => {
    const secondary = concat(
      new Uint8Array([0xff, 0xd8]),
      segment(0xe1, utf8("Exif\0\0GPSLatitude")),
      new Uint8Array([0xff, 0xd9]),
    );
    await assertServedClean(concat(baseJpeg(), secondary), "image/jpeg");
  });

  test("a png iCCP chunk carrying GPS is not served", async () => {
    const profile = concat(utf8("sRGB\0"), Uint8Array.from([0]), utf8("GPSLatitude"));
    await assertServedClean(insertBeforeIend(minimalPng(), pngChunk("iCCP", profile)), "image/png");
  });

  test("a png ancillary chunk and bytes after IEND are not served", async () => {
    const custom = pngChunk("gpSx", utf8("GPSLatitude"));
    await assertServedClean(insertBeforeIend(minimalPng(), custom), "image/png");
    await assertServedClean(concat(minimalPng(), utf8("GPSLatitude-after-IEND")), "image/png");
  });

  test("HEIC and WebP get a specific admin message", async () => {
    await withStores(async (stores) => {
      const cookie = await login(stores);
      for (const [name, type] of [
        ["shot.heic", "image/heic"],
        ["shot.webp", "image/webp"],
      ] as const) {
        const form = new FormData();
        form.set("legId", "sf-reno");
        form.set("body", "note");
        form.set("photo", new File([Uint8Array.from([1, 2, 3, 4])], name, { type }));
        const response = await dispatchAdmin(
          "log",
          new Request("http://127.0.0.1/api/admin/log", {
            method: "POST",
            headers: { origin: "http://127.0.0.1", cookie },
            body: form,
          }),
        );
        assert.equal(response.status, 400);
        assert.equal(await response.text(), UNSUPPORTED_CAMERA_FORMAT);
      }
    });
  });
});

async function assertServedClean(fixture: Uint8Array, type: string): Promise<void> {
  const fixtureText = Buffer.from(fixture).toString("latin1");
  assert.match(fixtureText, /GPS/);
  const stripped = stripImageMetadata(fixture, type);
  assertClean(stripped, type);
  await withStores(async () => {
    await addLog({
      legId: "sf-reno",
      body: "The pass was clear",
      photo: { bytes: fixture, type },
      now: new Date(Date.now() - 60_000),
    });
    const { readPublic } = await import("../src/server/data");
    const trip = await readPublic();
    const photoId = trip.logs.at(-1)?.photoId;
    assert.ok(photoId);
    const served = await releasedPhoto(photoId, new Date());
    assert.ok(served);
    assertClean(served.bytes, type);
    const servedText = Buffer.from(served.bytes).toString("latin1");
    assert.equal(servedText.includes("Exif"), false);
    assert.equal(servedText.includes("GPS"), false);
    assert.equal(servedText.includes("XMP"), false);
    assert.equal(servedText.includes("GPSLatitude"), false);
  });
}

function assertClean(bytes: Uint8Array, type: string): void {
  if (type === "image/jpeg") {
    assert.equal(bytes[0], 0xff);
    assert.equal(bytes[1], 0xd8);
    assert.equal(bytes.at(-2), 0xff);
    assert.equal(bytes.at(-1), 0xd9);
    const last = bytes.length - 2;
    for (let index = 2; index < last - 1; index += 1) {
      if (bytes[index] === 0xff && bytes[index + 1] === 0xd9) {
        assert.fail("jpeg has an end marker before the final two bytes");
      }
    }
    return;
  }
  const types = walkPng(bytes);
  assert.equal(types[0], "IHDR");
  assert.equal(types.at(-1), "IEND");
  assert.ok(types.includes("IDAT"));
  for (const chunkType of types) {
    assert.ok(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "sBIT"].includes(chunkType));
  }
}

function baseJpeg(): Uint8Array {
  const sof = segment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
  const sos = segment(0xda, Uint8Array.from([0x00]));
  return concat(Uint8Array.from([0xff, 0xd8]), sof, sos, Uint8Array.from([0x7f, 0xff, 0xd9]));
}

function minimalPng(): Uint8Array {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
}

function insertBeforeIend(png: Uint8Array, extra: Uint8Array): Uint8Array {
  const iend = png.length - 12;
  return concat(png.slice(0, iend), extra, png.slice(iend));
}

function segment(marker: number, data: Uint8Array): Uint8Array {
  const length = data.length + 2;
  const out = new Uint8Array(4 + data.length);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = (length >> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(data, 4);
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = utf8(type);
  const body = concat(typeBytes, data);
  const crc = crc32(body);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc);
  return out;
}

function walkPng(bytes: Uint8Array): string[] {
  assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const types: string[] = [];
  let index = 8;
  while (index < bytes.length) {
    assert.ok(index + 12 <= bytes.length);
    const length = new DataView(bytes.buffer, bytes.byteOffset + index, 4).getUint32(0);
    const type = Buffer.from(bytes.slice(index + 4, index + 8)).toString("latin1");
    const total = 12 + length;
    assert.ok(index + total <= bytes.length);
    const body = bytes.slice(index + 4, index + 8 + length);
    const stored = new DataView(bytes.buffer, bytes.byteOffset + index + 8 + length, 4).getUint32(0);
    assert.equal(crc32(body), stored, type);
    types.push(type);
    index += total;
    if (type === "IEND") {
      assert.equal(index, bytes.length);
      break;
    }
  }
  return types;
}

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) {
    c ^= byte;
    for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
