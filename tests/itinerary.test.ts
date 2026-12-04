import assert from "node:assert/strict";
import { test } from "node:test";
import { createRouteSeed } from "../src/data/route";
import { viewPublic } from "../src/lib/publish";
import { calendarDate, dayPlans, progressLine, tripMoment } from "../src/lib/itinerary";

const view = viewPublic(createRouteSeed(), new Date("2027-01-01T18:00:00Z"));
const plans = dayPlans(view.legs);

test("calendarDate uses the Chicago calendar day", () => {
  assert.equal(calendarDate(new Date("2027-06-12T04:30:00Z")), "2027-06-11");
  assert.equal(calendarDate(new Date("2027-06-12T18:00:00Z")), "2027-06-12");
});

test("each night is one day row with lodging, miles, and fuel", () => {
  assert.equal(plans.length, 12);
  const denver = plans.find((plan) => plan.town === "Denver");
  assert.ok(denver);
  assert.equal(denver.workWeek, true);
  assert.equal(denver.from, "2027-06-10");
  assert.equal(denver.through, "2027-06-16");
  assert.equal(denver.hotel, "The Rally Hotel");
  assert.equal(denver.route, "Moab → Denver");
  assert.equal(denver.milesLabel, "354 mi");
  assert.match(denver.roadNote, /Eisenhower Tunnel/);
  assert.match(denver.roadNote, /Front Range/);
  assert.equal(denver.stayText, "Not started");
  assert.match(denver.fuelText ?? "", /fuel stop/);
  const slc = plans.find((plan) => plan.id === "wendover-slc");
  assert.equal(slc?.milesLabel, "121 mi");
  assert.match(slc?.fuelText ?? "", /inside the safe range/);
});

test("trip moment is next, tonight, or home", () => {
  const before = tripMoment(new Date("2027-06-01T18:00:00Z"), plans, view.legs, view.totalMiles);
  assert.equal(before.phase, "before");
  assert.equal(before.headline, "San Francisco");
  assert.equal(before.riddenMiles, 0);

  const week = tripMoment(new Date("2027-06-12T18:00:00Z"), plans, view.legs, view.totalMiles);
  assert.equal(week.phase, "tonight");
  assert.equal(week.kicker, "This week");
  assert.equal(week.headline, "Denver");

  const home = tripMoment(new Date("2027-06-28T18:00:00Z"), plans, view.legs, view.totalMiles);
  assert.equal(home.phase, "home");
  assert.equal(home.headline, "Virginia Beach");
});

test("the progress line states miles once", () => {
  const same = progressLine({
    riddenMiles: 0,
    enteredMiles: 3116,
    plannedMiles: 3116,
    bookedOrDone: 0,
    rideCount: 11,
    workCount: 3,
    planningPercent: 0,
  });
  assert.equal(same, "0 of 3,116 miles ridden. 0 of 11 rides booked or ridden. 3 work stops. Planning published 0%.");
  const changed = progressLine({
    riddenMiles: 218,
    enteredMiles: 2900,
    plannedMiles: 3116,
    bookedOrDone: 1,
    rideCount: 11,
    workCount: 3,
    planningPercent: 40,
  });
  assert.equal(
    changed,
    "218 miles ridden. 2,900 entered of 3,116 planned. 1 of 11 rides booked or ridden. 3 work stops. Planning published 40%.",
  );
});

test("ridden miles count only released ridden legs", () => {
  const ridden = viewPublic(
    {
      ...createRouteSeed(),
      legs: createRouteSeed().legs.map((leg) =>
        leg.id === "sf-reno" ? { ...leg, status: "ridden", riddenSavedAt: "2027-06-06T12:00:00Z" } : leg,
      ),
    },
    new Date("2027-06-07T18:00:00Z"),
  );
  const moment = tripMoment(new Date("2027-06-06T18:00:00Z"), dayPlans(ridden.legs), ridden.legs, ridden.totalMiles);
  assert.equal(moment.riddenMiles, 218);
  assert.equal(moment.plannedMiles, ridden.totalMiles);
});
