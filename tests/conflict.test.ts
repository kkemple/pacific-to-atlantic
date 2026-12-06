import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { addLog, readPrivate, readPublic, saveLeg } from "../src/server/data";
import { failCompareAndSetOnCall, failNextCompareAndSet, failNextSetBytes, resetStoreFaults } from "../src/server/store";
import { withStores } from "./helpers";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

beforeEach(() => {
  resetStoreFaults();
  process.env.PTA_STORE = "memory";
  process.env.ADMIN_PASSWORD = "correct-horse-battery";
  process.env.SESSION_SECRET = "session-secret-for-tests";
});

describe("conditional trip save", () => {
  test("a lost compare-and-set leaves the trip unchanged and stores no photo", async () => {
    await withStores(async (stores) => {
      await readPublic();
      failNextCompareAndSet();
      await assert.rejects(() =>
        addLog({
          legId: "sf-reno",
          body: "The pass was clear",
          photo: { bytes: PNG, type: "image/png" },
        }),
      );
      assert.deepEqual(await stores.privateStore.listByteKeys(), []);
      const afterLog = await readPublic();
      assert.equal(afterLog.logs.length, 0);

      failNextCompareAndSet();
      await assert.rejects(() =>
        saveLeg({
          id: "sf-reno",
          title: "San Francisco → Reno",
          kind: "ride",
          workWeek: false,
          fromPlace: "san-francisco",
          toPlace: "reno",
          miles: "220",
          roadNote: "I-80",
          order: "2",
          plan: "locked",
          progress: "ridden",
          reservation: "confirmed",
          confirmationNumber: "CONF-9K2M-4410",
          stay: "CANARY_STAY",
          on: "1999-01-02",
          dayNote: "",
          note: "",
          fuel: "",
          lodging: "",
          food: "",
          spent: "",
        }),
      );
      const pub = await readPublic();
      const priv = await readPrivate();
      assert.equal(pub.legs.find((leg) => leg.id === "sf-reno")?.progress, "not-started");
      assert.equal(pub.legs.find((leg) => leg.id === "sf-reno")?.plan, "draft");
      assert.equal(priv.legs["sf-reno"]?.reservation.kind, "none");
      assert.equal(priv.legs["sf-reno"]?.stay, "");
      assert.equal(priv.departOn, "");
      assert.deepEqual(await stores.privateStore.listByteKeys(), []);
    });
  });

  test("a failed byte write does not publish a log entry", async () => {
    await withStores(async (stores) => {
      await readPublic();
      failNextSetBytes();
      await assert.rejects(() =>
        addLog({
          legId: "sf-reno",
          body: "The pass was clear",
          photo: { bytes: PNG, type: "image/png" },
        }),
      );
      assert.equal((await readPublic()).logs.length, 0);
      assert.deepEqual(await stores.privateStore.listByteKeys(), []);
    });
  });

  test("setBytes failure plus a failed rollback leaves no log row and no photoId", async () => {
    await withStores(async (stores) => {
      await readPublic();
      failNextSetBytes();
      failCompareAndSetOnCall(2);
      await assert.rejects(() =>
        addLog({
          legId: "sf-reno",
          body: "The pass was clear",
          photo: { bytes: PNG, type: "image/png" },
        }),
      );
      const pub = await readPublic();
      assert.equal(pub.logs.length, 0);
      assert.equal(
        pub.logs.some((entry) => entry.photoId),
        false,
      );
      const raw = (await stores.privateStore.getText("state")) ?? "";
      assert.equal(raw.includes("photo/"), false);
      assert.equal(/"photoId":"[^"]+"/.test(raw), false);
      assert.deepEqual(await stores.privateStore.listByteKeys(), []);
    });
  });

  test("an empty etag does not write", async () => {
    await withStores(async (stores) => {
      await stores.privateStore.setText("k", "old");
      const wrote = await stores.privateStore.compareAndSetText("k", "new", "");
      assert.equal(wrote, false);
      assert.equal(await stores.privateStore.getText("k"), "old");
    });
  });
});
