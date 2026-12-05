import assert from "node:assert/strict";
import { test } from "node:test";
import { createRouteSeed } from "../src/data/route";
import { viewPublic } from "../src/lib/publish";
import { calendarDate, dayPlans, tripMoment } from "../src/lib/itinerary";

const view = viewPublic(createRouteSeed(), new Date("2027-01-01T18:00:00Z"));
const plans = dayPlans(view.legs);

test("calendarDate uses the Chicago calendar day", () => {
  assert.equal(calendarDate(new Date("2027-05-08T04:30:00Z")), "2027-05-07");
  assert.equal(calendarDate(new Date("2027-05-08T18:00:00Z")), "2027-05-08");
});

test("each night is one day row with lodging, miles, and fuel", () => {
  assert.equal(plans.length, 12);
  const denver = plans.find((plan) => plan.town === "Denver");
  assert.ok(denver);
  assert.equal(denver.workWeek, true);
  assert.equal(denver.dateStart, "Thu, May 6");
  assert.equal(denver.dateEnd, "Wed, May 12");
  assert.equal(denver.hotel, "The Rally Hotel");
  assert.equal(denver.route, "Moab → Denver");
  assert.equal(denver.milesLabel, "354 mi");
  assert.match(denver.note, /Moab → Denver/);
  assert.match(denver.note, /Eisenhower Tunnel/);
  assert.match(denver.note, /Front Range/);
  assert.match(denver.note, /Past the 188-mile safe range/);
  assert.equal(denver.stayText, "Not started");
  assert.equal(denver.fuelLabel, "7.5 gal / $25.32 / 1 stop");
  assert.equal(denver.fuelStops, 1);
  const slc = plans.find((plan) => plan.id === "wendover-slc");
  assert.equal(slc?.dateStart, "Tue, May 4");
  assert.equal(slc?.dateEnd, null);
  assert.equal(slc?.milesLabel, "121 mi");
  assert.equal(slc?.fuelLabel, "2.6 gal / $8.66 / 0 stops");
  assert.match(slc?.note ?? "", /Inside the safe range/);
});

test("trip moment is next, tonight, or home", () => {
  const before = tripMoment(new Date("2027-04-27T18:00:00Z"), plans, view.legs, view.totalMiles);
  assert.equal(before.phase, "before");
  assert.equal(before.headline, "San Francisco");
  assert.equal(before.riddenMiles, 0);
  assert.equal(before.detail, "Sat, May 1. Seal Rock Inn.");

  const week = tripMoment(new Date("2027-05-08T18:00:00Z"), plans, view.legs, view.totalMiles);
  assert.equal(week.phase, "tonight");
  assert.equal(week.kicker, "This week");
  assert.equal(week.headline, "Denver");

  const home = tripMoment(new Date("2027-05-24T18:00:00Z"), plans, view.legs, view.totalMiles);
  assert.equal(home.phase, "home");
  assert.equal(home.headline, "Virginia Beach");
});

test("ridden miles count only released ridden legs", () => {
  const ridden = viewPublic(
    {
      ...createRouteSeed(),
      legs: createRouteSeed().legs.map((leg) =>
        leg.id === "sf-reno" ? { ...leg, progress: "ridden", riddenSavedAt: "2027-05-02T12:00:00Z" } : leg,
      ),
    },
    new Date("2027-05-03T18:00:00Z"),
  );
  const moment = tripMoment(new Date("2027-05-02T18:00:00Z"), dayPlans(ridden.legs), ridden.legs, ridden.totalMiles);
  assert.equal(moment.riddenMiles, 218);
  assert.equal(moment.plannedMiles, ridden.totalMiles);
});

test("the seeded route has eleven rides and three work stops", () => {
  assert.equal(view.rideCount, 11);
  assert.equal(view.workCount, 3);
});
