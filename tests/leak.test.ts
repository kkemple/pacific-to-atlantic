import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, test } from "node:test";
import { createRouteSeed } from "../src/data/route";
import type { PublicView } from "../src/lib/public-types";
import { addLog, importDocument, loadPublicView, releasedPhoto, saveLeg, saveSettings } from "../src/server/data";
import { withStores } from "./helpers";

const TOKENS = [
  "carrierNote",
  "dealerNote",
  "ptoNote",
  "flightNote",
  "shipNote",
  "departOn",
  "returnOn",
  "dayNote",
  "lodging",
  "checklist",
  "riddenSavedAt",
  "CANARY_STAY",
  "CANARY_COST",
  "CANARY_CARRIER",
  "CANARY_LIST",
  "1999-01-02",
  "CONF-9K2M-4410",
  "confirmationNumber",
];

const PUBLIC_FILES = [
  "src/pages/index.astro",
  "src/pages/404.astro",
  "src/pages/media/[id].ts",
  "src/components/RouteMap.astro",
  "src/components/Itinerary.astro",
  "src/data/plan.ts",
  "src/lib/range.ts",
  "src/components/RideLog.astro",
  "src/layouts/Base.astro",
  "src/styles/global.css",
  "public/robots.txt",
  "public/favicon.svg",
];

const VIEW_KEYS = new Set([
  "seasonLabel",
  "routeLabel",
  "title",
  "dek",
  "departureLabel",
  "totalMiles",
  "planningPercent",
  "legCount",
  "rideCount",
  "workCount",
  "lockedOrRidden",
  "milesEntered",
  "legs",
  "logs",
  "segments",
  "id",
  "order",
  "kind",
  "miles",
  "plan",
  "progress",
  "roadNote",
  "fromPlace",
  "toPlace",
  "workWeek",
  "rideNumber",
  "legId",
  "legTitle",
  "body",
  "photoUrl",
  "fromId",
  "toId",
]);

beforeEach(() => {
  process.env.PTA_STORE = "memory";
  process.env.ADMIN_PASSWORD = "correct-horse-battery";
  process.env.SESSION_SECRET = "session-secret-for-tests";
});

describe("private data stays off the public page", () => {
  test("import, save, and the delay do not copy private fields into the public view", async () => {
    await withStores(async (stores) => {
      await importDocument(
        JSON.stringify({
          public: { delayHours: 0 },
          private: {
            departOn: "1999-01-02",
            returnOn: "1999-01-03",
            shipNote: "CANARY_CARRIER ship",
            carrierNote: "CANARY_CARRIER",
            dealerNote: "CANARY_CARRIER dealer",
            flightNote: "CANARY_CARRIER flight",
            ptoNote: "CANARY_LIST work",
            budget: [{ label: "CANARY_COST", estimate: "1", actual: "2" }],
            checklist: [{ group: "CANARY_LIST", text: "CANARY_LIST item", done: true, note: "CANARY_LIST note" }],
            legs: {
              "sf-reno": {
                stay: "CANARY_STAY",
                on: "1999-01-02",
                dayNote: "CANARY_STAY day",
                note: "CANARY_STAY note",
                fuel: "9",
                lodging: "8",
                food: "7",
                spent: "6",
              },
            },
          },
          logs: [{ legId: "sf-reno", body: "The pass was clear", savedAt: "1999-01-02T00:00:00.000Z" }],
        }),
      );

      await saveLeg({
        id: "sf-reno",
        title: "San Francisco → Reno",
        kind: "ride",
        workWeek: false,
        fromPlace: "san-francisco",
        toPlace: "reno",
        miles: "220",
        roadNote: "I-80 · Donner Summit (7,200 ft), open year-round.",
        order: "2",
        plan: "locked",
        progress: "not-started",
        reservation: "none",
        confirmationNumber: "",
        stay: "CANARY_STAY",
        on: "1999-01-02",
        dayNote: "CANARY_STAY day",
        note: "CANARY_STAY note",
        fuel: "9",
        lodging: "8",
        food: "7",
        spent: "6",
      });
      await saveLeg({
        id: "sf-reno",
        title: "San Francisco → Reno",
        kind: "ride",
        workWeek: false,
        fromPlace: "san-francisco",
        toPlace: "reno",
        miles: "220",
        roadNote: "I-80 · Donner Summit (7,200 ft), open year-round.",
        order: "2",
        plan: "locked",
        progress: "ridden",
        reservation: "confirmed",
        confirmationNumber: "CONF-9K2M-4410",
        stay: "CANARY_STAY",
        on: "1999-01-02",
        dayNote: "CANARY_STAY day",
        note: "CANARY_STAY note",
        fuel: "9",
        lodging: "8",
        food: "7",
        spent: "6",
      });

      const immediate = await loadPublicView(new Date());
      assert.equal(immediate.legs.find((leg) => leg.id === "sf-reno")?.progress, "ridden");
      assert.equal(immediate.legs.find((leg) => leg.id === "sf-reno")?.plan, "locked");
      assert.ok(immediate.logs.some((entry) => entry.body === "The pass was clear"));
      assertClean(immediate);

      await saveSettings({
        dek: createRouteSeed().dek,
        departureLabel: "May 2027",
        totalMiles: "3125",
        planningPercent: "0",
        delayAmount: "48",
        delayUnit: "hours",
      });
      const held = await loadPublicView(new Date());
      assert.equal(held.legs.find((leg) => leg.id === "sf-reno")?.progress, "not-started");
      assert.equal(held.legs.find((leg) => leg.id === "sf-reno")?.plan, "locked");
      assert.equal(held.logs.length, 0);
      assertClean(held);

      const parsed: unknown = JSON.parse((await stores.privateStore.getText("state")) ?? "{}");
      if (!isRecord(parsed)) throw new Error("state was not an object");
      const current = parsed;
      const smuggled = createRouteSeed();
      await stores.privateStore.setText(
        "state",
        JSON.stringify({
          public: {
            ...smuggled,
            stay: "CANARY_STAY",
            checklist: ["CANARY_LIST"],
            legs: smuggled.legs.map((leg) => ({ ...leg, stay: "CANARY_STAY", lodging: "CANARY_COST" })),
          },
          private: current.private,
        }),
      );
      assertClean(await loadPublicView(new Date()));
    });
  });

  test("a photo is bytes from the private store, and only after the delay", async () => {
    await withStores(async (stores) => {
      const bytes = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      );
      await addLog({
        legId: "sf-reno",
        body: "The pass was clear",
        photo: { bytes, type: "image/png" },
      });
      await saveSettings({
        dek: createRouteSeed().dek,
        departureLabel: "May 2027",
        totalMiles: "3125",
        planningPercent: "0",
        delayAmount: "10",
        delayUnit: "hours",
      });
      const parsed: unknown = JSON.parse((await stores.privateStore.getText("state")) ?? "{}");
      const photoId = firstPhotoId(parsed);
      assert.ok(photoId);
      assert.equal(await stores.publicStore.getBytes(`photo/${photoId}`), null);
      assert.ok(await stores.privateStore.getBytes(`photo/${photoId}`));
      assert.equal(await releasedPhoto(photoId, new Date()), null);

      const later = new Date(Date.now() + 11 * 60 * 60 * 1000);
      const released = await releasedPhoto(photoId, later);
      if (!released) throw new Error("missing photo");
      assert.equal(Buffer.compare(Buffer.from(released.bytes), bytes), 0);
      assert.equal(released.type, "image/png");
      assert.equal(await releasedPhoto("not-a-uuid", later), null);
    });
  });

  test("the published itinerary dates are public and the private canary date is not", () => {
    const plan = readFileSync("src/data/plan.ts", "utf8");
    for (const date of ["2027-04-12", "2027-05-01", "2027-05-02", "2027-05-23"]) {
      assert.equal(plan.includes(date), true, date);
    }
    assert.equal(plan.includes("1999-01-02"), false);
    const home = readFileSync("src/pages/index.astro", "utf8");
    assert.equal(home.includes("1999-01-02"), false);
  });

  test("public source files do not name private fields or ship client scripts", () => {
    const routeSource = readFileSync("src/data/route.ts", "utf8");
    for (const token of TOKENS) {
      if (token === "riddenSavedAt") continue;
      assert.equal(routeSource.includes(token), false, `src/data/route.ts contains ${token}`);
    }

    for (const file of PUBLIC_FILES) {
      const source = readFileSync(file, "utf8");
      for (const token of TOKENS) {
        assert.equal(source.includes(token), false, `${file} contains ${token}`);
      }
      assert.equal(/<script/i.test(source), false, file);
      assert.equal(source.includes("client:"), false, file);
    }

    const clientDirectives = walk("src").filter((file) => readFileSync(file, "utf8").includes("client:"));
    assert.deepEqual(clientDirectives, []);
    const homeGate = walk("src").filter((file) => /I'm home|hold until home|name="home"/i.test(readFileSync(file, "utf8")));
    assert.deepEqual(homeGate, []);
  });

  test("the built public output does not contain private field names", () => {
    const root = path.resolve("dist");
    assert.ok(statSync(root).isDirectory(), "dist/ is missing. Run npm run build before npm test.");
    const hits: string[] = [];
    for (const file of walk(root)) {
      if (/\.(woff2?|png|jpe?g|gif|webp|ico|map)$/i.test(file)) continue;
      const source = readFileSync(file, "utf8");
      for (const token of TOKENS) {
        if (source.includes(token)) hits.push(`${path.relative(root, file)}:${token}`);
      }
    }
    assert.deepEqual(hits, []);
  });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function firstPhotoId(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.public) || !Array.isArray(value.public.logs)) return null;
  const entry = value.public.logs[0];
  if (!isRecord(entry) || typeof entry.photoId !== "string") return null;
  return entry.photoId;
}

function assertClean(view: PublicView): void {
  const serialized = JSON.stringify(view);
  for (const token of TOKENS) {
    assert.equal(serialized.includes(token), false, token);
  }
  walkKeys(view);
}

function walkKeys(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) walkKeys(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value)) {
    assert.equal(VIEW_KEYS.has(key), true, key);
    walkKeys(nested);
  }
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}
