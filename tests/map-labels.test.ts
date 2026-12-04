import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mapCities } from "../src/data/us-map";
import { LABEL_FONT, boxesOverlap, labelBox } from "../src/lib/map-labels";

test("map labels do not overlap each other or their dots", () => {
  const boxes = mapCities.map((city) => ({ city, box: labelBox(city) }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const first = boxes[i];
      const second = boxes[j];
      if (!first || !second) continue;
      assert.equal(
        boxesOverlap(first.box, second.box, 3),
        false,
        `${first.city.name} overlaps ${second.city.name}`,
      );
    }
  }
  for (const { city, box } of boxes) {
    for (const mark of mapCities) {
      const covers = box.left - 4 < mark.x && box.right + 4 > mark.x && box.top - 4 < mark.y && box.bottom + 4 > mark.y;
      assert.equal(covers, false, `${city.name} covers ${mark.name}`);
    }
    assert.ok(box.left > 0 && box.right < 640 && box.top > 0 && box.bottom < 400, city.name);
  }
});

test("city labels are drawn at the measured size", () => {
  const css = readFileSync("src/styles/global.css", "utf8");
  assert.equal(LABEL_FONT, 16);
  assert.match(css, /\.city-label \{[^}]*font-size: 16px;/);
  assert.match(css, /position: sticky;/);
});
