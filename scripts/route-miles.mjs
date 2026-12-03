/**
 * Recompute planned leg miles from the public OSRM driving router.
 * No API key. Prints miles; it does not write src/data/plan.ts.
 *
 *   node scripts/route-miles.mjs
 */
const points = [
  ["sf", -122.4194, 37.7749],
  ["reno", -119.8138, 39.5296],
  ["wendover", -114.0376, 40.7372],
  ["slc", -111.891, 40.7608],
  ["spanish-fork", -111.6549, 40.1149],
  ["price", -110.8108, 39.5994],
  ["green-river", -110.1617, 38.9956],
  ["moab", -109.5498, 38.5733],
  ["crescent-junction", -109.815, 38.916],
  ["denver", -104.9903, 39.7392],
  ["hays", -99.3268, 38.8792],
  ["kc", -94.5786, 39.0997],
  ["stl", -90.1994, 38.627],
  ["louisville", -85.7585, 38.2527],
  ["lewisburg", -80.4456, 37.8018],
  ["vb", -75.978, 36.8529],
];

const groups = [
  ["sf-reno", [0]],
  ["reno-wendover", [1]],
  ["wendover-slc", [2]],
  ["slc-moab", [3, 4, 5, 6]],
  ["moab-denver", [7, 8]],
  ["denver-hays", [9]],
  ["hays-kc", [10]],
  ["kc-stl", [11]],
  ["stl-louisville", [12]],
  ["louisville-lewisburg", [13]],
  ["lewisburg-vb", [14]],
];

const path = points.map(([, lon, lat]) => `${lon},${lat}`).join(";");
const url = `https://router.project-osrm.org/route/v1/driving/${path}?overview=false`;
const response = await fetch(url);
if (!response.ok) {
  console.error(`OSRM ${response.status}`);
  process.exit(1);
}
const body = await response.json();
if (body.code !== "Ok") {
  console.error(body.code || "OSRM failed");
  process.exit(1);
}
const meters = body.routes[0].legs.map((leg) => leg.distance);
let total = 0;
for (const [id, indexes] of groups) {
  const sum = indexes.reduce((miles, index) => miles + meters[index], 0);
  const rounded = Math.round(sum / 1609.344);
  total += rounded;
  console.log(`${id}\t${rounded}`);
}
console.log(`total\t${total}`);
