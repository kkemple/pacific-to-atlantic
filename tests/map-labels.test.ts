import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mapCities } from "../src/data/us-map";
import { createRouteSeed } from "../src/data/route";
import {
  LABEL_FONT,
  ROUTE_CLEARANCE,
  boxesOverlap,
  labelBox,
  markerBox,
  closestCity,
  segmentClearance,
} from "../src/lib/map-labels";
import { viewPublic } from "../src/lib/publish";

const view = viewPublic(createRouteSeed(), new Date("2027-01-01T18:00:00Z"));
const byId = new Map(mapCities.map((city) => [city.id, city]));
const workWeeks = new Set(view.legs.filter((leg) => leg.workWeek).map((leg) => leg.toPlace));

test("map labels stay clear of each other, the markers, and the route", () => {
  const boxes = mapCities.map((city) => ({ city, box: labelBox(city) }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const first = boxes[i];
      const second = boxes[j];
      if (!first || !second) continue;
      assert.equal(boxesOverlap(first.box, second.box, 3), false, `${first.city.name} overlaps ${second.city.name}`);
    }
  }
  for (const { city, box } of boxes) {
    for (const mark of mapCities) {
      assert.equal(
        boxesOverlap(box, markerBox(mark, workWeeks.has(mark.id)), 4),
        false,
        `${city.name} overlaps the ${mark.name} marker`,
      );
    }
    const anchor = closestCity(city.x + city.dx, city.y + city.dy, mapCities);
    assert.equal(anchor?.id, city.id, `${city.name} is anchored closer to ${anchor?.name ?? "nothing"}`);
    assert.ok(box.left > 0 && box.right < 640 && box.top > 0 && box.bottom < 400, city.name);
  }
  for (const segment of view.segments) {
    if (segment.fromId === segment.toId) continue;
    const from = byId.get(segment.fromId);
    const to = byId.get(segment.toId);
    if (!from || !to) continue;
    for (const { city, box } of boxes) {
      const clearance = segmentClearance(box, from.x, from.y, to.x, to.y);
      assert.ok(
        clearance >= ROUTE_CLEARANCE,
        `${city.name} is ${clearance.toFixed(1)} from ${from.name} → ${to.name}`,
      );
    }
  }
});

test("city labels are drawn at the measured size", () => {
  const css = readFileSync("src/styles/global.css", "utf8");
  assert.equal(LABEL_FONT, 21);
  assert.match(css, /\.city-label \{[^}]*font-size: 21px;/);
});

test("the map column sticks while the days scroll", () => {
  const css = readFileSync("src/styles/global.css", "utf8");
  assert.match(css, /\.map-panel \{[^}]*position: sticky;/);
});
