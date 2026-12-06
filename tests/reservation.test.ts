import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, test } from "node:test";
import { createRouteSeed } from "../src/data/route";
import { planLabel, progressLabel } from "../src/lib/format";
import { PLAN_STATES, RIDE_PROGRESSES } from "../src/lib/public-types";
import { viewPublic } from "../src/lib/publish";
import { importDocument, loadPublicView, readPrivate, readPublic, saveLeg } from "../src/server/data";
import { dispatchAdmin } from "../src/server/handlers";
import {
  ConfirmationNumber,
  reservationFromForm,
  type Reservation,
} from "../src/server/private-types";
import { formRequest, login, PASSWORD, SECRET, withStores } from "./helpers";

const CONFIRMATION = "CONF-9K2M-4410";

function typeChecks(): true {
  const missing: { kind: "confirmed" } extends Reservation ? never : true = true;
  const emptyNumber: "" extends ConfirmationNumber ? never : true = true;
  const plainString: string extends ConfirmationNumber ? never : true = true;
  const confirmedShape: { kind: "confirmed"; confirmationNumber: "" } extends Reservation ? never : true = true;
  return missing && emptyNumber && plainString && confirmedShape;
}

beforeEach(() => {
  process.env.PTA_STORE = "memory";
  process.env.ADMIN_PASSWORD = PASSWORD;
  process.env.SESSION_SECRET = SECRET;
});

describe("reservation", () => {
  test("the type and the admin handler reject a confirmed reservation without a number", async () => {
    assert.equal(typeChecks(), true);
    assert.throws(() => ConfirmationNumber.parse(""), /Confirmation number/);
    assert.throws(() => ConfirmationNumber.parse("   "), /Confirmation number/);
    assert.throws(() => reservationFromForm("confirmed", ""), /Confirmation number/);
    assert.throws(() => reservationFromForm("confirmed", "  "), /Confirmation number/);
    assert.equal(ConfirmationNumber.parse("  A1 ").text, "A1");

    await withStores(async (stores) => {
      await readPublic();
      const cookie = await login(stores);
      const denied = await dispatchAdmin(
        "leg",
        formRequest("http://127.0.0.1/api/admin/leg", legFields({ reservation: "confirmed", confirmationNumber: "  " }), {
          cookie,
        }),
      );
      assert.equal(denied.status, 400);
      const priv = await readPrivate();
      assert.equal(priv.legs["sf-reno"]?.reservation.kind, "none");

      const saved = await dispatchAdmin(
        "leg",
        formRequest(
          "http://127.0.0.1/api/admin/leg",
          legFields({ reservation: "confirmed", confirmationNumber: `  ${CONFIRMATION}  ` }),
          { cookie },
        ),
      );
      assert.equal(saved.status, 303);
      const after = await readPrivate();
      const reservation = after.legs["sf-reno"]?.reservation;
      assert.equal(reservation?.kind, "confirmed");
      if (reservation?.kind !== "confirmed") throw new Error("missing confirmation");
      assert.equal(reservation.confirmationNumber.text, CONFIRMATION);

      const held = await dispatchAdmin(
        "leg",
        formRequest(
          "http://127.0.0.1/api/admin/leg",
          legFields({ reservation: "held", confirmationNumber: "SHOULD-NOT-STORE" }),
          { cookie },
        ),
      );
      assert.equal(held.status, 303);
      const heldLeg = (await readPrivate()).legs["sf-reno"]?.reservation;
      assert.equal(heldLeg?.kind, "held");
      const stored = (await stores.privateStore.getText("state")) ?? "";
      assert.equal(stored.includes("SHOULD-NOT-STORE"), false);
    });
  });

  test("the public payload and dist omit reservation data", async () => {
    const fixture = readFileSync("tests/fixtures/confirmed-reservation.json", "utf8");
    assert.equal(fixture.includes(CONFIRMATION), true);
    const parsed: unknown = JSON.parse(fixture);
    if (!isRecord(parsed) || !isRecord(parsed.reservation)) throw new Error("fixture");
    assert.equal(parsed.reservation.confirmationNumber, CONFIRMATION);

    await withStores(async (stores) => {
      await saveLeg(
        legInput({
          plan: "locked",
          progress: "not-started",
          reservation: "confirmed",
          confirmationNumber: CONFIRMATION,
        }),
      );
      const view = await loadPublicView(new Date());
      const serialized = JSON.stringify(view);
      const stored: unknown = JSON.parse((await stores.privateStore.getText("state")) ?? "{}");
      if (!isRecord(stored)) throw new Error("state");
      assert.equal(JSON.stringify(stored.public).includes(CONFIRMATION), false);
      assert.equal(JSON.stringify(stored.private).includes(`"confirmationNumber":"${CONFIRMATION}"`), true);
      assert.equal(serialized.includes(CONFIRMATION), false);
      assert.equal(serialized.includes("confirmationNumber"), false);
      assert.equal(serialized.includes("reservation"), false);
      assert.equal(serialized.includes("reserved"), false);
      assert.equal(serialized.includes('"booked"'), false);
      assert.equal(serialized.includes('"planned"'), false);
      const leg = view.legs.find((item) => item.id === "sf-reno");
      assert.equal(leg?.plan, "locked");
      assert.equal(leg?.progress, "not-started");
      assert.equal("reservation" in (leg ?? {}), false);
      assert.equal("status" in (leg ?? {}), false);
    });

    const publicTypes = readFileSync("src/lib/public-types.ts", "utf8");
    assert.equal(publicTypes.includes("reservation"), false);
    assert.equal(publicTypes.includes("confirmationNumber"), false);
    assert.equal(publicTypes.includes("booked"), false);
    assert.equal(publicTypes.includes("planned"), false);

    const root = path.resolve("dist");
    assert.ok(statSync(root).isDirectory(), "dist/ is missing. Run npm run build before npm test.");
    const hits: string[] = [];
    for (const file of walk(root)) {
      if (/\.(woff2?|png|jpe?g|gif|webp|ico|map)$/i.test(file)) continue;
      const source = readFileSync(file, "utf8");
      if (source.includes(CONFIRMATION)) hits.push(path.relative(root, file));
    }
    assert.deepEqual(hits, []);
  });

  test("legacy stored status migrates at parse", async () => {
    await withStores(async (stores) => {
      const seed = createRouteSeed();
      const legacyLegs = seed.legs.map((leg) => {
        const status =
          leg.id === "sf-reno" ? "ridden" : leg.id === "reno-wendover" ? "booked" : leg.id === "wendover-slc" ? "planned" : "not-started";
        return {
          id: leg.id,
          order: leg.order,
          kind: leg.kind,
          title: leg.title,
          fromPlace: leg.fromPlace,
          toPlace: leg.toPlace,
          miles: leg.miles,
          roadNote: leg.roadNote,
          workWeek: leg.workWeek,
          status,
          fallbackStatus: status === "ridden" ? "booked" : status,
          riddenSavedAt: status === "ridden" ? "2027-06-06T12:00:00.000Z" : null,
        };
      });
      await stores.privateStore.setText(
        "state",
        JSON.stringify({
          public: { ...seed, legs: legacyLegs },
          private: {
            departOn: "",
            returnOn: "",
            shipNote: "",
            carrierNote: "",
            dealerNote: "",
            flightNote: "",
            ptoNote: "",
            budget: [],
            checklist: [],
            legs: {
              "sf-reno": {
                stay: "",
                on: "",
                dayNote: "",
                note: "",
                fuel: "",
                lodging: "",
                food: "",
                spent: "",
              },
            },
          },
        }),
      );

      const pub = await readPublic();
      const reno = pub.legs.find((leg) => leg.id === "sf-reno");
      const booked = pub.legs.find((leg) => leg.id === "reno-wendover");
      const planned = pub.legs.find((leg) => leg.id === "wendover-slc");
      const fresh = pub.legs.find((leg) => leg.id === "slc-moab");
      assert.equal(reno?.plan, "locked");
      assert.equal(reno?.progress, "ridden");
      assert.equal(reno?.riddenSavedAt, "2027-06-06T12:00:00.000Z");
      assert.equal(booked?.plan, "locked");
      assert.equal(booked?.progress, "not-started");
      assert.equal(planned?.plan, "draft");
      assert.equal(planned?.progress, "not-started");
      assert.equal(fresh?.plan, "draft");
      assert.equal(fresh?.progress, "not-started");
      assert.equal("status" in (reno ?? {}), false);

      const priv = await readPrivate();
      assert.equal(priv.legs["sf-reno"]?.reservation.kind, "none");
      assert.equal(priv.legs["reno-wendover"]?.reservation.kind, "none");
      assert.equal(
        pub.legs.every((leg) => priv.legs[leg.id]?.reservation.kind === "none"),
        true,
      );

      const view = viewPublic(pub, new Date("2027-06-07T18:00:00Z"));
      const serialized = JSON.stringify(view);
      assert.equal(serialized.includes('"booked"'), false);
      assert.equal(serialized.includes('"planned"'), false);
      assert.equal(serialized.includes("reservation"), false);
      assert.equal(view.legs.find((leg) => leg.id === "sf-reno")?.progress, "ridden");
      assert.equal(view.legs.find((leg) => leg.id === "sf-reno")?.plan, "locked");
      assert.equal(view.lockedOrRidden, 2);
    });
  });

  test("legacy status migrates on import", async () => {
    await withStores(async () => {
      await readPublic();
      await importDocument(
        JSON.stringify({
          public: {
            legs: [
              { id: "sf-reno", status: "ridden", fallbackStatus: "booked" },
              { id: "reno-wendover", status: "booked", fallbackStatus: "booked" },
              { id: "wendover-slc", status: "planned", fallbackStatus: "planned" },
              { id: "slc-moab", status: "not-started", fallbackStatus: "not-started" },
            ],
          },
        }),
      );
      const pub = await readPublic();
      const reno = pub.legs.find((leg) => leg.id === "sf-reno");
      const booked = pub.legs.find((leg) => leg.id === "reno-wendover");
      const planned = pub.legs.find((leg) => leg.id === "wendover-slc");
      const fresh = pub.legs.find((leg) => leg.id === "slc-moab");
      assert.equal(reno?.plan, "locked");
      assert.equal(reno?.progress, "ridden");
      assert.equal(booked?.plan, "locked");
      assert.equal(booked?.progress, "not-started");
      assert.equal(planned?.plan, "draft");
      assert.equal(planned?.progress, "not-started");
      assert.equal(fresh?.plan, "draft");
      assert.equal(fresh?.progress, "not-started");
      const priv = await readPrivate();
      for (const id of ["sf-reno", "reno-wendover", "wendover-slc", "slc-moab"]) {
        assert.equal(priv.legs[id]?.reservation.kind, "none", id);
      }
    });
  });
});

test("the map legend matches plan and ride progress", () => {
  const map = readFileSync("src/components/RouteMap.astro", "utf8");
  const start = map.indexOf('<ul class="legend">');
  const end = map.indexOf("</ul>", start);
  const legend = map.slice(start, end);
  const labels = [...legend.matchAll(/<li>(?:(?!<\/li>).)*<\/li>/g)].map((match) =>
    match[0].replace(/<[^>]+>/g, "").trim(),
  );
  assert.deepEqual(labels, [
    ...RIDE_PROGRESSES.map((progress) => progressLabel(progress)),
    ...PLAN_STATES.map((plan) => planLabel(plan)),
    "Work week",
  ]);
  assert.equal(/booked|planned|reserved/i.test(legend), false);
  const css = readFileSync("src/styles/global.css", "utf8");
  for (const name of [...RIDE_PROGRESSES, ...PLAN_STATES, "work"]) {
    assert.equal(css.includes(`.swatch.${name}`), true, name);
  }
  assert.equal(css.includes("booked"), false);
  assert.equal(css.includes("planned"), false);
});

function legFields(extra: { reservation: string; confirmationNumber: string }): Record<string, string> {
  return {
    id: "sf-reno",
    title: "San Francisco → Reno",
    kind: "ride",
    fromPlace: "san-francisco",
    toPlace: "reno",
    miles: "218",
    roadNote: "I-80",
    order: "2",
    plan: "draft",
    progress: "not-started",
    stay: "",
    on: "",
    dayNote: "",
    note: "",
    fuel: "",
    lodging: "",
    food: "",
    spent: "",
    ...extra,
  };
}

function legInput(fields: { plan: string; progress: string; reservation: string; confirmationNumber: string }) {
  return {
    id: "sf-reno",
    title: "San Francisco → Reno",
    kind: "ride",
    workWeek: false,
    fromPlace: "san-francisco",
    toPlace: "reno",
    miles: "218",
    roadNote: "I-80",
    order: "2",
    stay: "",
    on: "",
    dayNote: "",
    note: "",
    fuel: "",
    lodging: "",
    food: "",
    spent: "",
    ...fields,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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
