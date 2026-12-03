import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadDotEnv } from "./env";

loadDotEnv();

export type TextRecord = { text: string; etag: string };

export interface Kv {
  getText(key: string): Promise<string | null>;
  getTextRecord(key: string): Promise<TextRecord | null>;
  setText(key: string, value: string): Promise<void>;
  /**
   * Write only when the current etag matches. `null` means the key must be absent.
   * Returns false when the compare fails. An empty etag is refused: without one
   * the write cannot be conditional.
   */
  compareAndSetText(key: string, value: string, expectedEtag: string | null): Promise<boolean>;
  getBytes(key: string): Promise<Uint8Array | null>;
  setBytes(key: string, value: Uint8Array): Promise<void>;
  listByteKeys(): Promise<string[]>;
  delete(key: string): Promise<void>;
}

export type StorePair = {
  publicStore: Kv;
  privateStore: Kv;
};

const localStores = new AsyncLocalStorage<StorePair>();
let casFailures = 0;
let byteFailures = 0;
let casCalls = 0;
let casFailOn = 0;

/** Test hook: the next memory compare-and-set calls return false and write nothing. */
export function failNextCompareAndSet(times = 1): void {
  casFailures += times;
}

/** Test hook: the Nth memory compare-and-set (1-based) returns false and writes nothing. */
export function failCompareAndSetOnCall(n: number): void {
  casCalls = 0;
  casFailOn = n;
}

export function resetStoreFaults(): void {
  casFailures = 0;
  byteFailures = 0;
  casCalls = 0;
  casFailOn = 0;
}

/** Test hook: the next memory byte writes throw and store nothing. */
export function failNextSetBytes(times = 1): void {
  byteFailures += times;
}

export function runWithStores<T>(stores: StorePair, fn: () => Promise<T>): Promise<T> {
  return localStores.run(stores, fn);
}

export function createMemoryStores(): StorePair {
  return { publicStore: memoryKv(), privateStore: memoryKv() };
}

export function publicStore(): Kv {
  return pair().publicStore;
}

export function privateStore(): Kv {
  return pair().privateStore;
}

function pair(): StorePair {
  const local = localStores.getStore();
  if (local) return local;
  if (process.env.PTA_STORE === "memory") {
    throw new Error("PTA_STORE=memory requires runWithStores().");
  }
  if (process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT) {
    return netlifyPair();
  }
  return filePair();
}

const netlifySingleton: { pair?: StorePair } = {};

function netlifyPair(): StorePair {
  if (!netlifySingleton.pair) {
    netlifySingleton.pair = {
      publicStore: netlifyKv("pta-public"),
      privateStore: netlifyKv("pta-private"),
    };
  }
  return netlifySingleton.pair;
}

const fileSingleton: { pair?: StorePair } = {};

function filePair(): StorePair {
  if (!fileSingleton.pair) {
    const root = process.env.PTA_DATA_DIR || path.join(process.cwd(), ".data");
    fileSingleton.pair = {
      publicStore: fileKv(path.join(root, "pta-public")),
      privateStore: fileKv(path.join(root, "pta-private")),
    };
  }
  return fileSingleton.pair;
}

function memoryKv(): Kv {
  const text = new Map<string, TextRecord>();
  const bytes = new Map<string, Uint8Array>();
  let sequence = 0;
  return {
    async getText(key) {
      return text.get(key)?.text ?? null;
    },
    async getTextRecord(key) {
      const record = text.get(key);
      return record ? { text: record.text, etag: record.etag } : null;
    },
    async setText(key, value) {
      sequence += 1;
      text.set(key, { text: value, etag: String(sequence) });
    },
    async compareAndSetText(key, value, expectedEtag) {
      casCalls += 1;
      if (casFailOn > 0 && casCalls === casFailOn) {
        casFailOn = 0;
        return false;
      }
      if (casFailures > 0) {
        casFailures -= 1;
        return false;
      }
      // An empty etag cannot prove this write is conditional, so refuse it.
      if (expectedEtag === "") return false;
      const current = text.get(key) ?? null;
      const currentEtag = current?.etag ?? null;
      if (currentEtag !== expectedEtag) return false;
      sequence += 1;
      text.set(key, { text: value, etag: String(sequence) });
      return true;
    },
    async getBytes(key) {
      const value = bytes.get(key);
      return value ? new Uint8Array(value) : null;
    },
    async setBytes(key, value) {
      if (byteFailures > 0) {
        byteFailures -= 1;
        throw new Error("setBytes failed");
      }
      bytes.set(key, new Uint8Array(value));
    },
    async listByteKeys() {
      return [...bytes.keys()];
    },
    async delete(key) {
      text.delete(key);
      bytes.delete(key);
    },
  };
}

function safeKey(key: string): string {
  if (!/^[a-zA-Z0-9._/-]{1,200}$/.test(key) || key.includes("..") || key.startsWith("/")) {
    throw new Error("Invalid store key.");
  }
  return key;
}

function fileKv(dir: string): Kv {
  const fileFor = (key: string) => path.join(dir, safeKey(key));
  return {
    async getText(key) {
      const record = await this.getTextRecord(key);
      return record?.text ?? null;
    },
    async getTextRecord(key) {
      try {
        const text = await readFile(fileFor(key), "utf8");
        return { text, etag: hashText(text) };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async setText(key, value) {
      await writeAtomic(fileFor(key), value);
    },
    async compareAndSetText(key, value, expectedEtag) {
      if (expectedEtag === "") return false;
      const current = await this.getTextRecord(key);
      const currentEtag = current?.etag ?? null;
      if (currentEtag !== expectedEtag) return false;
      await writeAtomic(fileFor(key), value);
      return true;
    },
    async getBytes(key) {
      try {
        return new Uint8Array(await readFile(fileFor(key)));
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async setBytes(key, value) {
      await writeAtomic(fileFor(key), value);
    },
    async listByteKeys() {
      return [];
    },
    async delete(key) {
      await rm(fileFor(key), { force: true });
    },
  };
}

async function writeAtomic(file: string, value: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, value);
  await rename(temp, file);
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function hashText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function netlifyKv(name: string): Kv {
  return {
    async getText(key) {
      const record = await this.getTextRecord(key);
      return record?.text ?? null;
    },
    async getTextRecord(key) {
      const store = await open(name);
      const result = await store.getWithMetadata(key, { consistency: "strong", type: "text" });
      if (!result || typeof result.data !== "string") return null;
      return { text: result.data, etag: result.etag ?? "" };
    },
    async setText(key, value) {
      const store = await open(name);
      await store.set(key, value);
    },
    async compareAndSetText(key, value, expectedEtag) {
      // No etag means the write cannot be conditional. Refuse it instead of last-write-wins.
      if (expectedEtag === "") return false;
      const store = await open(name);
      const result = await store.set(
        key,
        value,
        expectedEtag === null ? { onlyIfNew: true } : { onlyIfMatch: expectedEtag },
      );
      return result.modified;
    },
    async getBytes(key) {
      const store = await open(name);
      const value = await store.get(key, { type: "arrayBuffer", consistency: "strong" });
      if (!value) return null;
      return new Uint8Array(value);
    },
    async setBytes(key, value) {
      const store = await open(name);
      const copy = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
      await store.set(key, copy);
    },
    async listByteKeys() {
      const store = await open(name);
      const listed = await store.list({ prefix: "photo/" });
      return listed.blobs.map((blob) => blob.key);
    },
    async delete(key) {
      const store = await open(name);
      await store.delete(key);
    },
  };
}

async function open(name: string) {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name, consistency: "strong" });
}
