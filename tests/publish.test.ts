import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { PLANNED_TOTAL_MILES, RIDE_MILES } from "../src/data/plan";
import { createRouteSeed } from "../src/data/route";
import { isReleased, viewPublic } from "../src/lib/publish";
import type { PublicTrip } from "../src/lib/public-types";

const STAMP = "2099-08-08T01:02:03.000Z";
const NOW = new Date("2099-08-08T12:00:00.000Z");

describe("publish delay", () => {
  test("the seeded route is public, immediate, and carries the road miles", () => {
    const seed = createRouteSeed();
    assert.equal(seed.delayHours, 0);
    assert.equal(seed.legs.length, 14);
    assert.equal(seed.legs.filter((leg) => leg.kind === "ride").length, 11);
    assert.equal(seed.legs.filter((leg) => leg.kind === "work").length, 3);
    assert.deepEqual(
      seed.legs.filter((leg) => leg.kind === "ride").map((leg) => leg.miles),
      RIDE_MILES.map((leg) => leg.miles),
    );
    assert.equal(
      seed.legs.filter((leg) => leg.kind === "work").every((leg) => leg.miles === null),
      true,
    );
    assert.equal(seed.totalMiles, PLANNED_TOTAL_MILES);
    assert.equal(seed.departureLabel, "May 2027");
    assert.equal("home" in seed, false);

    const view = viewPublic(seed, NOW);
    assert.equal(view.lockedOrRidden, 0);
    const home = readFileSync(new URL("../src/pages/index.astro", import.meta.url), "utf8");
    const figures = home.slice(home.indexOf('<ul class="figures">'), home.indexOf("</ul>", home.indexOf('<ul class="figures">')));
    assert.match(figures, /figure-label">Rides</);
    assert.equal(figures.includes("Locked"), false);
    assert.equal(view.rideCount, 11);
    assert.equal(view.workCount, 3);
    assert.equal(view.logs.length, 0);
    assert.equal(view.legs.every((leg) => leg.progress === "not-started"), true);
    assert.equal(view.legs.every((leg) => leg.plan === "draft"), true);
  });

  test("delay 0 publishes ridden status and log entries immediately", () => {
    const view = viewPublic(withProgress(STAMP, 0), NOW);
    const reno = view.legs.find((leg) => leg.id === "sf-reno");
    assert.equal(reno?.progress, "ridden");
    assert.equal(reno?.plan, "locked");
    assert.equal(view.lockedOrRidden, 1);
    assert.equal(view.logs.length, 1);
    assert.equal(view.logs[0]?.body, "The pass was clear");
    assert.equal(JSON.stringify(view).includes(STAMP), false);
  });

  test("a released ridden draft ride counts toward the public figure", () => {
    const released = viewPublic(draftRidden(STAMP, 0), NOW);
    const reno = released.legs.find((leg) => leg.id === "sf-reno");
    assert.equal(reno?.plan, "draft");
    assert.equal(reno?.progress, "ridden");
    assert.equal(released.lockedOrRidden, 1);

    const waiting = viewPublic(draftRidden("2099-08-06T13:00:00.000Z", 48), NOW);
    assert.equal(waiting.legs.find((leg) => leg.id === "sf-reno")?.progress, "not-started");
    assert.equal(waiting.lockedOrRidden, 0);
  });

  test("a delay hides ridden status and log entries until it elapses", () => {
    const waiting = viewPublic(withProgress("2099-08-06T13:00:00.000Z", 48), NOW);
    assert.equal(waiting.legs.find((leg) => leg.id === "sf-reno")?.progress, "not-started");
    assert.equal(waiting.legs.find((leg) => leg.id === "sf-reno")?.plan, "locked");
    assert.equal(waiting.logs.length, 0);
    assert.equal(waiting.lockedOrRidden, 1);

    const ready = viewPublic(withProgress("2099-08-06T11:00:00.000Z", 48), NOW);
    assert.equal(ready.legs.find((leg) => leg.id === "sf-reno")?.progress, "ridden");
    assert.equal(ready.logs.length, 1);
    assert.equal(ready.logs[0]?.body, "The pass was clear");

    const exact = viewPublic(withProgress("2099-08-06T12:00:00.000Z", 48), NOW);
    assert.equal(exact.legs.find((leg) => leg.id === "sf-reno")?.progress, "ridden");
    assert.equal(isReleased("2099-08-06T12:00:00.000Z", 48, NOW), true);
    assert.equal(isReleased("2099-08-06T13:00:00.000Z", 48, NOW), false);
    assert.equal(isReleased(null, 48, NOW), false);
    assert.equal(isReleased(null, 0, NOW), true);
  });
});

function draftRidden(savedAt: string, delayHours: number): PublicTrip {
  const trip = createRouteSeed();
  trip.delayHours = delayHours;
  const leg = trip.legs.find((item) => item.id === "sf-reno");
  if (!leg) throw new Error("missing leg");
  leg.progress = "ridden";
  leg.plan = "draft";
  leg.riddenSavedAt = savedAt;
  return trip;
}

function withProgress(savedAt: string, delayHours: number): PublicTrip {
  const trip = createRouteSeed();
  trip.delayHours = delayHours;
  const leg = trip.legs.find((item) => item.id === "sf-reno");
  if (!leg) throw new Error("missing leg");
  leg.progress = "ridden";
  leg.plan = "locked";
  leg.riddenSavedAt = savedAt;
  trip.logs.push({
    id: "11111111-1111-4111-8111-111111111111",
    legId: "sf-reno",
    body: "The pass was clear",
    photoId: "22222222-2222-4222-8222-222222222222",
    photoType: "image/png",
    savedAt,
  });
  return trip;
}
