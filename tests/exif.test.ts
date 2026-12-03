import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { addLog, releasedPhoto } from "../src/server/data";
import { stripImageMetadata } from "../src/server/image";
import { withStores } from "./helpers";

beforeEach(() => {
  process.env.PTA_STORE = "memory";
  process.env.ADMIN_PASSWORD = "correct-horse-battery";
  process.env.SESSION_SECRET = "session-secret-for-tests";
});

describe("photo metadata", () => {
  test("a jpeg with GPS exif is stored and served without Exif or GPS markers", async () => {
    const fixture = gpsJpeg();
    const fixtureText = Buffer.from(fixture).toString("latin1");
    assert.match(fixtureText, /Exif/);
    assert.match(fixtureText, /GPSLatitude/);

    await withStores(async () => {
      await addLog({
        legId: "sf-reno",
        body: "The pass was clear",
        photo: { bytes: fixture, type: "image/jpeg" },
        now: new Date(Date.now() - 60_000),
      });
      const { readPublic } = await import("../src/server/data");
      const trip = await readPublic();
      const photoId = trip.logs[0]?.photoId;
      assert.ok(photoId);
      const served = await releasedPhoto(photoId, new Date());
      assert.ok(served);
      const servedText = Buffer.from(served.bytes).toString("latin1");
      assert.equal(servedText.includes("Exif"), false);
      assert.equal(servedText.includes("GPS"), false);
      assert.equal(served.bytes[0], 0xff);
      assert.equal(served.bytes[1], 0xd8);
    });
  });

  test("png text and time chunks are dropped", () => {
    const png = pngWithText("GPSLatitude");
    const stripped = stripImageMetadata(png, "image/png");
    const text = Buffer.from(stripped).toString("latin1");
    assert.equal(text.includes("GPSLatitude"), false);
    assert.equal(text.includes("tEXt"), false);
    assert.equal(stripped[0], 137);
  });

  test("webp is rejected", () => {
    assert.throws(() => stripImageMetadata(new Uint8Array([1, 2, 3, 4]), "image/webp"));
  });
});

function gpsJpeg(): Uint8Array {
  const exif = segment(0xe1, utf8("Exif\0\0GPSLatitude"));
  const comment = segment(0xfe, utf8("GPS"));
  const scan = segment(0xda, new Uint8Array([0x00]));
  return concat(new Uint8Array([0xff, 0xd8]), exif, comment, scan, new Uint8Array([0xff, 0xd9]));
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

function pngWithText(payload: string): Uint8Array {
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = chunk("IHDR", Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
  const text = chunk("tEXt", utf8(payload));
  const time = chunk("tIME", Uint8Array.from([7, 207, 1, 2, 0, 0, 0]));
  const iend = chunk("IEND", new Uint8Array());
  return concat(signature, ihdr, text, time, iend);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(utf8(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, 0);
  return out;
}
