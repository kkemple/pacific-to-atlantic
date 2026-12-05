import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { anchors, bike, fuelForRide, nights, PLANNED_TOTAL_MILES, RIDE_MILES } from "../src/data/plan";
import { createRouteSeed } from "../src/data/route";
import {
  fuelCostCents,
  fuelStopsForLeg,
  gallonsForMiles,
  legExceedsSafeRange,
  safeRangeMiles,
} from "../src/lib/range";
import { upgradePickupTitle, upgradePublishedMiles } from "../src/server/data";

test("safe range is 80 percent of 5 gal at 47 mpg", () => {
  assert.equal(safeRangeMiles(5, 47), 188);
  assert.equal(bike.safeRangeMiles, 188);
  assert.equal(gallonsForMiles(188, 47), 4);
  assert.equal(fuelStopsForLeg(188, 188), 0);
  assert.equal(legExceedsSafeRange(188, 188), false);
  assert.equal(fuelStopsForLeg(189, 188), 1);
  assert.equal(legExceedsSafeRange(189, 188), true);
  assert.equal(fuelStopsForLeg(0, 188), 0);
  assert.equal(fuelCostCents(1, 4.693), 469);
});

test("fuel stops flag every riding day past the safe range", () => {
  const reno = fuelForRide("sf-reno");
  const basin = fuelForRide("reno-wendover");
  const salt = fuelForRide("wendover-slc");
  if (!reno || !basin || !salt) throw new Error("missing leg");
  assert.equal(reno.miles, 218);
  assert.equal(reno.stops, 1);
  assert.equal(reno.overRange, true);
  assert.equal(basin.miles, 398);
  assert.equal(basin.stops, 2);
  assert.equal(basin.overRange, true);
  assert.equal(salt.miles, 121);
  assert.equal(salt.stops, 0);
  assert.equal(salt.overRange, false);
  assert.equal(
    RIDE_MILES.reduce((sum, leg) => sum + leg.miles, 0),
    PLANNED_TOTAL_MILES,
  );
  assert.equal(PLANNED_TOTAL_MILES, 3116);
});

test("trip milestones are Ship, Depart, and Home", () => {
  const page = readFileSync(new URL("../src/pages/index.astro", import.meta.url), "utf8");
  const start = page.indexOf('<ul class="key-dates">');
  const end = page.indexOf("</ul>", start);
  const list = page.slice(start, end);
  const labels = [...list.matchAll(/<span>([^<]*)<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(labels, ["Ship", "Depart", "Home"]);
});

test("published dates and hotels cover every night from pickup through home", () => {
  assert.deepEqual(anchors, {
    ship: "2027-04-12",
    departSanFrancisco: "2027-05-02",
    home: "2027-05-23",
  });
  const first = nights[0];
  if (!first) throw new Error("missing first night");
  assert.equal(first.from, "2027-05-01");
  let cursor: string = first.from;
  for (const night of nights) {
    assert.equal(night.from, cursor);
    assert.ok(night.hotel.length > 0);
    assert.ok(night.town.length > 0);
    assert.match(night.url, /^https:\/\//);
    cursor = nextDay(night.through);
  }
  assert.equal(cursor, nextDay(anchors.home));
  assert.ok(nights.some((night) => night.town === "Denver" && night.from === "2027-05-06" && night.through === "2027-05-12"));
  assert.ok(nights.some((night) => night.town === "Louisville" && night.from === "2027-05-16" && night.through === "2027-05-21"));
  assert.deepEqual(
    nights.flatMap((night) => (night.rideId ? [night.rideId] : [])),
    RIDE_MILES.map((leg) => leg.id),
  );
});

test("every stay keeps its weekday", () => {
  assert.deepEqual(anchors, {
    ship: "2027-04-12",
    departSanFrancisco: "2027-05-02",
    home: "2027-05-23",
  });
  assert.deepEqual(
    nights.map((night) => ({
      town: night.town,
      from: night.from,
      through: night.through,
      fromWeekday: weekday(night.from),
      throughWeekday: weekday(night.through),
    })),
    [
      { town: "San Francisco", from: "2027-05-01", through: "2027-05-01", fromWeekday: "Sat", throughWeekday: "Sat" },
      { town: "Reno", from: "2027-05-02", through: "2027-05-02", fromWeekday: "Sun", throughWeekday: "Sun" },
      { town: "Wendover", from: "2027-05-03", through: "2027-05-03", fromWeekday: "Mon", throughWeekday: "Mon" },
      { town: "Salt Lake City", from: "2027-05-04", through: "2027-05-04", fromWeekday: "Tue", throughWeekday: "Tue" },
      { town: "Moab", from: "2027-05-05", through: "2027-05-05", fromWeekday: "Wed", throughWeekday: "Wed" },
      { town: "Denver", from: "2027-05-06", through: "2027-05-12", fromWeekday: "Thu", throughWeekday: "Wed" },
      { town: "Hays", from: "2027-05-13", through: "2027-05-13", fromWeekday: "Thu", throughWeekday: "Thu" },
      { town: "Kansas City", from: "2027-05-14", through: "2027-05-14", fromWeekday: "Fri", throughWeekday: "Fri" },
      { town: "St. Louis", from: "2027-05-15", through: "2027-05-15", fromWeekday: "Sat", throughWeekday: "Sat" },
      { town: "Louisville", from: "2027-05-16", through: "2027-05-21", fromWeekday: "Sun", throughWeekday: "Fri" },
      { town: "Lewisburg", from: "2027-05-22", through: "2027-05-22", fromWeekday: "Sat", throughWeekday: "Sat" },
      { town: "Virginia Beach", from: "2027-05-23", through: "2027-05-23", fromWeekday: "Sun", throughWeekday: "Sun" },
    ],
  );
});

test("a stored pickup title picks up the seed title", () => {
  const seeded = createRouteSeed().legs.find((leg) => leg.id === "sf-pickup");
  assert.equal(seeded?.title, "San Francisco — pick up bike");
  const trip = createRouteSeed();
  const pickup = trip.legs.find((leg) => leg.id === "sf-pickup");
  if (!pickup) throw new Error("missing pickup");
  pickup.title = "San Francisco — fly in, pick up bike";
  assert.equal(upgradePickupTitle(trip), true);
  assert.equal(pickup.title, seeded?.title);
  assert.equal(upgradePickupTitle(trip), false);
  assert.equal(upgradePickupTitle(createRouteSeed()), false);
});

test("an untouched 3125-mile seed picks up the road miles", () => {
  const trip = createRouteSeed();
  trip.totalMiles = 3125;
  for (const leg of trip.legs) leg.miles = leg.id === "sf-reno" ? 220 : null;
  assert.equal(upgradePublishedMiles(trip), true);
  assert.equal(trip.totalMiles, 3116);
  assert.equal(trip.legs.find((leg) => leg.id === "sf-reno")?.miles, 218);
  assert.equal(trip.legs.find((leg) => leg.id === "denver-week")?.miles, null);
  assert.equal(upgradePublishedMiles(trip), false);
  assert.equal(upgradePublishedMiles(createRouteSeed()), false);
});

function nextDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function weekday(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)),
  );
}
