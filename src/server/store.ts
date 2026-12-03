import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface Kv {
  getText(key: string): Promise<string | null>;
  setText(key: string, value: string): Promise<void>;
  getBytes(key: string): Promise<Uint8Array | null>;
  setBytes(key: string, value: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

export type StorePair = {
  publicStore: Kv;
  privateStore: Kv;
};

const localStores = new AsyncLocalStorage<StorePair>();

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
    const root = path.join(process.cwd(), ".data");
    fileSingleton.pair = {
      publicStore: fileKv(path.join(root, "pta-public")),
      privateStore: fileKv(path.join(root, "pta-private")),
    };
  }
  return fileSingleton.pair;
}

function memoryKv(): Kv {
  const text = new Map<string, string>();
  const bytes = new Map<string, Uint8Array>();
  return {
    async getText(key) {
      return text.get(key) ?? null;
    },
    async setText(key, value) {
      text.set(key, value);
    },
    async getBytes(key) {
      const value = bytes.get(key);
      return value ? new Uint8Array(value) : null;
    },
    async setBytes(key, value) {
      bytes.set(key, new Uint8Array(value));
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
      try {
        return await readFile(fileFor(key), "utf8");
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async setText(key, value) {
      await writeAtomic(fileFor(key), value);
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

function netlifyKv(name: string): Kv {
  return {
    async getText(key) {
      const store = await open(name);
      const value = await store.get(key, { consistency: "strong", type: "text" });
      return value ?? null;
    },
    async setText(key, value) {
      const store = await open(name);
      await store.set(key, value);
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
