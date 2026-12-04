import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { feature } from "topojson-client";
import { geoAlbers, geoPath } from "d3-geo";
import type { FeatureCollection } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";

const parsed: unknown = JSON.parse(
  readFileSync(new URL("../node_modules/us-atlas/states-10m.json", import.meta.url), "utf8"),
);
if (!isStatesTopology(parsed)) throw new Error("states topology is invalid");

const collection = feature(parsed, parsed.objects.states);
const lower: FeatureCollection = {
  type: "FeatureCollection",
  features: collection.features.filter((item) => {
    const id = Number(item.id);
    return id !== 2 && id !== 15 && id <= 56;
  }),
};

const width = 640;
const height = 400;
const projection = geoAlbers().fitExtent(
  [
    [28, 24],
    [width - 28, height - 28],
  ],
  lower,
);
const path = geoPath(projection);
if (typeof path.digits === "function") path.digits(1);

const states = lower.features
  .map((item) => {
    const d = path(item);
    if (!d) return null;
    return { id: String(item.id), d };
  })
  .filter((item) => item !== null);

const places = [
  { id: "san-francisco", name: "SF", lon: -122.4194, lat: 37.7749, dx: 12, dy: 30, anchor: "start" },
  { id: "reno", name: "Reno", lon: -119.8138, lat: 39.5296, dx: -12, dy: -24, anchor: "end" },
  { id: "wendover", name: "Wendover", lon: -114.0376, lat: 40.7372, dx: -8, dy: -56, anchor: "end" },
  { id: "salt-lake-city", name: "SLC", lon: -111.891, lat: 40.7608, dx: 0, dy: -24, anchor: "middle" },
  { id: "moab", name: "Moab", lon: -109.5498, lat: 38.5733, dx: 14, dy: 30, anchor: "start" },
  { id: "denver", name: "Denver", lon: -104.9903, lat: 39.7392, dx: 0, dy: -34, anchor: "middle" },
  { id: "hays", name: "Hays", lon: -99.3268, lat: 38.8792, dx: 0, dy: 34, anchor: "middle" },
  { id: "kansas-city", name: "KC", lon: -94.5786, lat: 39.0997, dx: 0, dy: -32, anchor: "middle" },
  { id: "st-louis", name: "St. Louis", lon: -90.1994, lat: 38.627, dx: -16, dy: 40, anchor: "middle" },
  { id: "louisville", name: "Louisville", lon: -85.7585, lat: 38.2527, dx: 18, dy: -42, anchor: "middle" },
  { id: "lewisburg", name: "Lewisburg", lon: -80.4456, lat: 37.8018, dx: 16, dy: -40, anchor: "start" },
  { id: "virginia-beach", name: "Va. Beach", lon: -75.978, lat: 36.8529, dx: 100, dy: 40, anchor: "end" },
];

const cities = places.map((place) => {
  const point = projection([place.lon, place.lat]);
  if (!point) throw new Error(`Could not project ${place.id}`);
  const x = point[0];
  const y = point[1];
  if (x === undefined || y === undefined) throw new Error(`Could not project ${place.id}`);
  return {
    id: place.id,
    name: place.name,
    x: round(x),
    y: round(y),
    dx: place.dx,
    dy: place.dy,
    anchor: place.anchor,
  };
});

for (let i = 0; i < cities.length; i += 1) {
  for (let j = i + 1; j < cities.length; j += 1) {
    const a = cities[i];
    const b = cities[j];
    if (!a || !b) continue;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (dist < 18) {
      console.warn(`Close dots: ${a.id} and ${b.id} (${dist.toFixed(1)}px)`);
    }
  }
}

const body = `export type MapAnchor = "start" | "middle" | "end";

export type MapCity = {
  id: string;
  name: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  anchor: MapAnchor;
};

export const mapSize = { width: ${width}, height: ${height} };

export const statePaths: { id: string; d: string }[] = ${JSON.stringify(states)};

export const mapCities: MapCity[] = ${JSON.stringify(cities, null, 2)};
`;

export function renderMapModule(): string {
  return body;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL("../src/data/us-map.ts", import.meta.url), body);
  console.log(`Wrote ${states.length} states and ${cities.length} cities.`);
  for (const city of cities) {
    console.log(`${city.id}\t${city.x}\t${city.y}`);
  }
}

function isStatesTopology(value: unknown): value is Topology<{ states: GeometryCollection }> {
  if (!isRecord(value) || value.type !== "Topology" || !Array.isArray(value.arcs) || !isRecord(value.objects)) return false;
  const states = value.objects.states;
  return isRecord(states) && states.type === "GeometryCollection" && Array.isArray(states.geometries);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
